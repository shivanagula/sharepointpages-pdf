# SharePoint Pages to PDF

This project is an HTTP service that opens an authenticated SharePoint page with
Playwright and returns the rendered page as a PDF. It is designed to preserve images
that SharePoint loads lazily while the page is scrolled.

The intended production flow is:

1. Power Automate receives or builds a SharePoint page URL.
2. Power Automate sends the URL to the `/convert` endpoint.
3. Express starts a headless Chromium browser with SharePoint authentication.
4. Playwright loads the page and scrolls the actual SharePoint content container.
5. Lazy-loaded images are requested, decoded, and checked before printing.
6. The service returns a Letter-size PDF to Power Automate.
7. Power Automate saves or distributes the PDF.

## Architecture

The application uses:

- SharePoint Online as the source of the pages
- Power Automate as the workflow/orchestration layer
- Node.js and Express for the HTTP API
- Playwright and Chromium for authenticated rendering
- Docker for packaging the service and browser dependencies
- Azure Container Registry for storing the image
- Azure Container Apps for hosting the service

## Repository Contents

- `server.js`: Express API and Playwright PDF conversion logic
- `capture-auth.js`: Interactive local helper for creating a Playwright auth state
- `package.json`: Node.js dependencies and start command
- `package-lock.json`: Locked dependency versions
- `Dockerfile`: Playwright-based container image definition
- `.gitignore`: Prevents local credentials and dependencies from being committed
- `.dockerignore`: Prevents local credentials and dependencies from entering the image
- `GITHUB_SETUP_GUIDE.txt`: Generic GitHub setup instructions

Do not commit or deploy these local files:

- `auth.json`
- `auth-base64.txt`
- `.env` files
- `node_modules/`
- Any password, cookie, token, certificate, or private key file

## Prerequisites

For local development:

- Windows PowerShell, macOS, or Linux shell
- Node.js 18 or newer
- npm
- A SharePoint account with access to every target page
- Playwright browser dependencies, or Docker Desktop

For Azure deployment:

- An Azure subscription
- Azure CLI installed and authenticated with `az login`
- An Azure Container Registry
- An Azure Container Apps environment
- Permission to create or update Container Apps secrets and revisions

For the workflow:

- A Power Automate flow that can make an HTTP POST request
- A destination for the generated PDF, such as SharePoint, OneDrive, or Blob Storage

## Authentication Model

The current implementation uses a Playwright storage-state JSON document encoded as
base64 in the `STORAGE_STATE_BASE64` environment variable. The storage state contains
browser cookies captured from an authenticated SharePoint session.

The current code does not authenticate with a Microsoft client ID and password at
runtime. It reuses the captured Playwright browser session. Therefore:

- The captured session must have access to all requested pages.
- The session can expire or be revoked.
- A fresh storage state must be captured when authentication expires.
- Authentication values must be stored as secrets, never in GitHub source files.

## Create Authentication State Locally

Run the interactive helper on a trusted development machine:

```powershell
npm install
node capture-auth.js
```

The browser opens the SharePoint login page. Complete sign-in, open a page that the
service must access, and press Enter in the terminal. The helper writes `auth.json`.

Convert the storage state to base64 for local use:

```powershell
$auth = [Convert]::ToBase64String(
  [Text.Encoding]::UTF8.GetBytes((Get-Content .\auth.json -Raw))
)
$env:STORAGE_STATE_BASE64 = $auth
```

The authentication state is sensitive. Do not paste it into source code, issues,
chat messages, Dockerfiles, or GitHub Actions logs.

## Run Locally

Install dependencies:

```powershell
npm install
```

Set the required environment variable. If a base64 file already exists locally:

```powershell
$env:STORAGE_STATE_BASE64 = (Get-Content .\auth-base64.txt -Raw).Trim()
```

Otherwise generate it from `auth.json` as shown in the authentication section.

Start the service:

```powershell
npm start
```

The service listens on port `3000` by default. Use another port with:

```powershell
$env:PORT = "8080"
npm start
```

Check that the service is running:

```powershell
Invoke-WebRequest http://localhost:3000/health
```

Expected response:

```json
{"status":"healthy"}
```

## API Reference

### `GET /health`

Returns a basic health response. It does not validate SharePoint authentication.

Example:

```powershell
Invoke-WebRequest http://localhost:3000/health
```

### `POST /convert`

Accepts a JSON body containing the SharePoint page URL:

```json
{
  "url": "https://your-tenant.sharepoint.com/sites/your-site/SitePages/your-page.aspx"
}
```

PowerShell example:

```powershell
$body = @{
  url = "https://your-tenant.sharepoint.com/sites/your-site/SitePages/your-page.aspx"
} | ConvertTo-Json

Invoke-WebRequest `
  -Uri http://localhost:3000/convert `
  -Method Post `
  -ContentType "application/json" `
  -Body $body `
  -OutFile .\sharepoint-page.pdf
```

The successful response has content type `application/pdf`. Errors return HTTP 500
with a JSON object containing an `error` message.

## How Image Loading Works

Modern SharePoint pages often load images only when their internal content area is
scrolled into view. Scrolling the browser window alone is not sufficient.

The service:

1. Forces existing images to use eager loading.
2. Copies `data-src` into `src` when a lazy-loaded image has no source.
3. Locates a scrollable SharePoint content container.
4. Scrolls in 300-pixel steps with a 450-millisecond pause between steps.
5. Checks the page bottom and allows additional content to expand.
6. Returns to the top of the page.
7. Waits for images to complete and checks that they have real dimensions.
8. Generates a Letter-size PDF with backgrounds enabled.

The current navigation timeout is 90 seconds. The service initially waits 6 seconds
for SharePoint web parts, allows up to 30 seconds for network idle, and allows up to
30 seconds for image completion.

## Power Automate Integration

Create or update a Power Automate flow with these logical steps:

1. Obtain a SharePoint page URL, for example from a list item, form, or loop.
2. Add an HTTP action.
3. Set the method to `POST`.
4. Set the URI to:

   `https://YOUR_CONTAINER_APP_HOSTNAME/convert`

5. Set the header:

   `Content-Type: application/json`

6. Set the body to:

```json
{
  "url": "https://your-tenant.sharepoint.com/sites/your-site/SitePages/your-page.aspx"
}
```

7. Add a file creation action in SharePoint, OneDrive, or Blob Storage.
8. Use the HTTP response body as the file content.
9. Give the output a `.pdf` file name.

For multiple pages, place the HTTP action inside an `Apply to each` loop and use the
current item URL in the JSON body. Configure the HTTP action timeout long enough for
SharePoint rendering and image loading.

The current `/convert` endpoint has no application-level authorization. Do not expose
it publicly without adding authentication or placing it behind an appropriate access
control layer. Also restrict accepted URLs to trusted SharePoint hostnames to prevent
the endpoint from loading arbitrary websites with the authenticated browser context.

## Docker

The Dockerfile uses the Microsoft Playwright image, which includes Chromium and the
Linux libraries required by Playwright.

Build the image:

```powershell
docker build -t sharepoint-pdf:latest .
```

Run the container locally:

```powershell
$auth = (Get-Content .\auth-base64.txt -Raw).Trim()
docker run --rm `
  -p 3000:3000 `
  -e STORAGE_STATE_BASE64=$auth `
  sharepoint-pdf:latest
```

Then test `http://localhost:3000/health` and `POST /convert` as described above.

### Playwright Version Note

The Docker base image and the npm package should use compatible Playwright versions.
Before production deployment, keep the Playwright version in `package.json` aligned
with the Playwright version in the Docker base image to reduce browser/client mismatch
risk.

## Azure Container Registry

Set variables for your Azure resources:

```powershell
$resourceGroup = "YOUR_RESOURCE_GROUP"
$registryName = "YOUR_ACR_NAME"
$imageName = "sharepoint-pdf"
$imageTag = "1.0.0"
```

Sign in:

```powershell
az login
az account set --subscription "YOUR_SUBSCRIPTION_ID_OR_NAME"
```

Build and push the image directly in Azure Container Registry:

```powershell
az acr build `
  --registry $registryName `
  --image "$imageName`:$imageTag" `
  .
```

The full image reference is:

```text
YOUR_ACR_NAME.azurecr.io/sharepoint-pdf:1.0.0
```

Ensure the Container App has permission to pull from the private registry. A managed
identity with the `AcrPull` role is preferred over storing registry passwords.

## Azure Container Apps

The container listens on port `3000` unless `PORT` is changed. Configure Container
Apps ingress to forward traffic to target port `3000`.

Store the authentication state as a Container App secret:

```powershell
$auth = (Get-Content .\auth-base64.txt -Raw).Trim()

az containerapp secret set `
  --name YOUR_CONTAINER_APP `
  --resource-group YOUR_RESOURCE_GROUP `
  --secrets storage-state-base64=$auth
```

Expose the secret to the container as the required environment variable:

```powershell
az containerapp update `
  --name YOUR_CONTAINER_APP `
  --resource-group YOUR_RESOURCE_GROUP `
  --set-env-vars STORAGE_STATE_BASE64=secretref:storage-state-base64
```

Deploy a new image revision:

```powershell
az containerapp update `
  --name YOUR_CONTAINER_APP `
  --resource-group YOUR_RESOURCE_GROUP `
  --image YOUR_ACR_NAME.azurecr.io/sharepoint-pdf:1.0.0
```

Check the deployed app and logs:

```powershell
az containerapp show `
  --name YOUR_CONTAINER_APP `
  --resource-group YOUR_RESOURCE_GROUP `
  --query properties.configuration.ingress.fqdn `
  --output tsv

az containerapp logs show `
  --name YOUR_CONTAINER_APP `
  --resource-group YOUR_RESOURCE_GROUP `
  --follow
```

Use the returned hostname to test:

```powershell
Invoke-WebRequest https://YOUR_CONTAINER_APP_HOSTNAME/health
```

Before production use, configure an HTTPS ingress endpoint, restrict access to the
intended callers, configure resource limits suitable for Chromium, and set health
probes for `/health`.

## Configuration Reference

| Setting | Required | Purpose |
| --- | --- | --- |
| `STORAGE_STATE_BASE64` | Yes | Base64-encoded Playwright storage state with valid SharePoint cookies |
| `PORT` | No | HTTP port; defaults to `3000` |

The current implementation obtains the page URL from the JSON request body rather than
from an environment variable. The page URL must be sent as `body.url` in the POST
request.

## Troubleshooting

### Redirected to Microsoft login

Likely causes:

- The captured storage state expired.
- The account cannot access the page.
- The required cookies were not included in `STORAGE_STATE_BASE64`.
- The Azure secret is missing or mapped to the wrong environment variable.

Capture a fresh `auth.json`, encode it again, and update the Container App secret.

### Images are missing from the PDF

Check that:

- The page is accessible with the captured account.
- The page uses the expected SharePoint content container.
- The request has enough time for scrolling and image downloads.
- Container App CPU and memory are sufficient for Chromium.
- The application logs do not report image or network timeouts.

### Request times out

Large pages can require more time because the service waits for web parts, scrolls the
page, downloads images, and prints the PDF. Check Container App logs and resource
limits. Also check the timeout configured in the Power Automate HTTP action.

### Browser launch fails in Docker

Verify that:

- The image is built from the Playwright base image in `Dockerfile`.
- The image was rebuilt after dependency or Dockerfile changes.
- Container Apps is running the intended image tag.
- The container has enough memory and CPU for Chromium.

### Power Automate receives an invalid file

Verify that:

- The HTTP method is `POST`.
- The request has `Content-Type: application/json`.
- The body contains a property named `url`.
- The response body is passed directly as binary file content.
- The output file name ends in `.pdf`.

### Azure image or revision problems

Check the ACR image name and tag, registry pull permissions, Container App ingress
target port, secret reference, environment variables, active revision, and Container
App logs.

## Security Checklist

Before production deployment:

- Rotate any authentication cookie or token that was exposed during development.
- Keep `auth.json`, `auth-base64.txt`, and all environment files out of Git.
- Confirm `.gitignore` and `.dockerignore` are present before building or committing.
- Use Azure Container App secrets for `STORAGE_STATE_BASE64`.
- Protect `/convert` from unauthenticated public access.
- Restrict requested URLs to approved SharePoint hostnames.
- Use a dedicated least-privilege SharePoint account where possible.
- Avoid logging request bodies or authentication values.
- Review Container App logs for accidental secret output.
- Rotate the storage state when the account session expires or access changes.

## GitHub Workflow

Review files before the first commit:

```powershell
git status --short
git diff --cached --check
git ls-files auth.json auth-base64.txt node_modules
```

The last command should produce no output.

Create and push the repository:

```powershell
git init
git branch -M main
git add .
git diff --cached --check
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
git push -u origin main
```

For later changes:

```powershell
git status
git add README.md server.js Dockerfile
git diff --cached --check
git commit -m "Describe the change"
git push
```

If the GitHub repository already contains an initial README or commit, integrate it
without overwriting the remote history:

```powershell
git pull --no-rebase --allow-unrelated-histories origin main --no-edit
git push -u origin main
```

Do not use `git push --force` for a shared repository. If a secret was ever committed,
rotate it immediately; deleting it from the current folder does not remove it from Git
history.
