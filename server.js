const express = require('express');
const { chromium } = require('playwright');

const app = express();
app.use(express.json());

app.get('/health', (req, res) => {
    res.json({ status: "healthy" });
});

app.post('/convert', async (req, res) => {
    let browser;

    try {
        const pageUrl = req.body.url;

        const storageState = JSON.parse(
            Buffer.from(
                process.env.STORAGE_STATE_BASE64,
                'base64'
            ).toString('utf8')
        );

        browser = await chromium.launch({
            headless: true,
            args: ['--no-sandbox', '--disable-dev-shm-usage']
        });

        const context = await browser.newContext({
            storageState,
            viewport: { width: 1440, height: 1200 }
        });

        const page = await context.newPage();

        await page.goto(pageUrl, {
            waitUntil: 'domcontentloaded',
            timeout: 90000
        });

        // Give SharePoint time to render web parts and images
        await page.waitForTimeout(6000);

        if (page.url().includes('login.microsoftonline.com')) {
            throw new Error('Authentication expired or access denied');
        }

        // ============================================================
        // KEY FIX: Modern SharePoint scrolls inside an INNER container
        // (contentScrollRegion), NOT the window. window.scrollTo() does
        // nothing, so middle/bottom images never load. We must find the
        // real scroll container and scroll THAT to trigger every image.
        // ============================================================
        await page.evaluate(async () => {
            const delay = (ms) => new Promise((r) => setTimeout(r, ms));

            const forceEager = () => {
                document.querySelectorAll('img').forEach((img) => {
                    img.loading = 'eager';
                    if (!img.src && img.dataset && img.dataset.src) {
                        img.src = img.dataset.src;
                    }
                });
            };

            // Find the SharePoint scroll container (fallback to window)
            const findScroller = () => {
                const candidates = [
                    document.querySelector('[data-automation-id="contentScrollRegion"]'),
                    document.querySelector('.SPPageChrome-content'),
                    document.querySelector('.spAppAggregatedPageBody'),
                    document.querySelector('[class*="contentScrollRegion"]'),
                    document.scrollingElement
                ];
                // Pick the first candidate that is actually scrollable
                for (const el of candidates) {
                    if (el && el.scrollHeight > el.clientHeight + 50) {
                        return el;
                    }
                }
                return document.scrollingElement || document.documentElement;
            };

            forceEager();

            const scroller = findScroller();
            const step = 300;
            const pause = 450;
            let pos = 0;

            for (let i = 0; i < 300; i++) {
                scroller.scrollTop = pos;
                // Also nudge the window in case some content uses it
                window.scrollTo(0, pos);
                await delay(pause);
                forceEager();

                const maxH = scroller.scrollHeight;
                pos += step;

                if (pos >= maxH) {
                    await delay(700);
                    if (scroller.scrollHeight <= maxH) {
                        break; // reached the real bottom
                    }
                }
            }

            // Back to top
            scroller.scrollTop = 0;
            window.scrollTo(0, 0);
            forceEager();
            await delay(800);

            // Explicitly decode every image so it's ready for print
            const imgs = Array.from(document.images);
            await Promise.all(
                imgs.map((img) => {
                    if (img.complete && img.naturalWidth > 0) return Promise.resolve();
                    return img.decode().catch(() => {});
                })
            );
        });

        // Wait for network to finish downloading images
        await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {
            console.log('networkidle not reached, continuing.');
        });

        // Final guarantee: every image decoded with real dimensions
        await page.waitForFunction(() => {
            const imgs = Array.from(document.images);
            if (imgs.length === 0) return true;
            return imgs.every((img) => img.complete && img.naturalWidth > 0);
        }, { timeout: 30000 }).catch(() => {
            console.log('Some images did not finish, continuing.');
        });

        await page.waitForTimeout(2000);

        // NO emulateMedia('screen') -> page.pdf() uses PRINT media,
        // which hides the left nav and gives clean multi-page output.
        const pdf = await page.pdf({
            format: 'Letter',
            printBackground: true
        });

        await browser.close();
        browser = null;

        res.set({ 'Content-Type': 'application/pdf' });
        res.send(pdf);

    } catch (err) {
        console.error(err);
        if (browser) {
            await browser.close().catch(() => {});
        }
        res.status(500).json({ error: err.message });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server listening on ${PORT}`);
});
