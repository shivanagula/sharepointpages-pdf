# SharePoint Pages to PDF

Node.js service that opens an authenticated SharePoint page with Playwright and returns a PDF. The service scrolls the SharePoint content area to trigger lazy-loaded images before creating the PDF.

## Requirements

- Node.js 18 or newer
- A SharePoint account with access to the target pages
- Playwright browser dependencies, or the provided Playwright Docker image

## Configuration

The service requires the `STORAGE_STATE_BASE64` environment variable. It must contain a base64-encoded Playwright storage-state JSON document containing valid SharePoint authentication cookies.

Never commit `auth.json`, `auth-base64.txt`, cookies, or other authentication values. They are excluded by `.gitignore` and `.dockerignore`.

To create a fresh local authentication state:

```powershell
node capture-auth.js
$env:STORAGE_STATE_BASE64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-Content .\auth.json -Raw)))
```

For Azure Container Apps, store the value as a Container App secret and expose it to the container as `STORAGE_STATE_BASE64`. Do not put it in GitHub source files.

## Run locally

Install dependencies:

```powershell
npm install
```

Start the service:

```powershell
$env:STORAGE_STATE_BASE64 = (Get-Content .\auth-base64.txt -Raw).Trim()
npm start
```

The service listens on port `3000` by default. Set `PORT` to use another port.

Check the service:

```powershell
Invoke-WebRequest http://localhost:3000/health
```

## Convert a SharePoint page

Send a POST request with a JSON body containing the SharePoint page URL:

```powershell
$body = @{ url = "https://your-tenant.sharepoint.com/sites/your-site/SitePages/your-page.aspx" } | ConvertTo-Json
Invoke-WebRequest -Uri http://localhost:3000/convert -Method Post -ContentType "application/json" -Body $body -OutFile .\sharepoint-page.pdf
```

The response is a PDF file. Authentication must have access to the requested page, and the session must not be expired.

## Docker

Build the image:

```powershell
docker build -t sharepoint-pdf .
```

Run the container using the authentication value from the local file:

```powershell
$auth = (Get-Content .\auth-base64.txt -Raw).Trim()
docker run --rm -p 3000:3000 -e STORAGE_STATE_BASE64=$auth sharepoint-pdf
```

The Docker image includes the browser dependencies required by Playwright.

## Azure Container Apps

Configure `STORAGE_STATE_BASE64` as a secret-backed environment variable in Azure Container Apps. The container listens on port `3000`.

Example Azure CLI commands:

```powershell
$auth = (Get-Content .\auth-base64.txt -Raw).Trim()

az containerapp secret set `
	--name YOUR_CONTAINER_APP `
	--resource-group YOUR_RESOURCE_GROUP `
	--secrets storage-state-base64=$auth

az containerapp update `
	--name YOUR_CONTAINER_APP `
	--resource-group YOUR_RESOURCE_GROUP `
	--set-env-vars STORAGE_STATE_BASE64=secretref:storage-state-base64
```

Protect the `/convert` endpoint with an access-control layer before exposing it publicly. Also restrict accepted URLs to trusted SharePoint hosts.

## GitHub

Files intended for source control include:

- `server.js`
- `Dockerfile`
- `package.json`
- `package-lock.json`
- `capture-auth.js`
- `.gitignore`
- `.dockerignore`
- `README.md`

Do not upload:

- `auth.json`
- `auth-base64.txt`
- `node_modules/`

Commit the README and push it to the existing repository:

```powershell
git add README.md
git commit -m "Add project documentation"
git push origin main
```

If the repository has not been connected yet:

```powershell
git remote add origin https://github.com/shivanagula/sharepointpages-pdf.git
git push -u origin main
```

Check what will be committed before running `git commit`:

```powershell
git status
git diff --cached --check
git ls-files auth.json auth-base64.txt node_modules
```

The last command should produce no output.
# sharepointpages-pdf
This project converts the SharePoint pages to PDF format
