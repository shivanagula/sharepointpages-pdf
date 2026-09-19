const { chromium } = require('playwright');

(async () => {
    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto('https://cxnexus.sharepoint.com/sites/TTECDigitalIT-India-ITTeamInnovationstudio/SitePages/Forms/ByAuthor.aspx');

    console.log('Login, open a KB page, then press ENTER');

    process.stdin.once('data', async () => {
        const state = await context.storageState();

        // Keep cookies only, drop large origins/localStorage
        const slimState = {
            cookies: state.cookies,
            origins: []
        };

        require('fs').writeFileSync(
            'auth.json',
            JSON.stringify(slimState)
        );

        console.log('slim auth.json created');
        await browser.close();
    });
})();