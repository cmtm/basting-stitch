# basting-stitch

Command-line tool that creates a Brother `.pes` file containing a single rectangular basting stitch.

## Web app

The repository now also includes a static browser app in `web/` that runs the same Python package locally with Pyodide.

```bash
cd web
npm install
npm run dev
```

For a production build:

```bash
cd web
npm run build
```

## Deploy to GitHub Pages

This repo includes a GitHub Actions workflow at `.github/workflows/deploy.yml` that
builds the static app from `web/` and publishes `web/dist` to GitHub Pages.

To enable it:

1. Push the repository to GitHub.
2. In GitHub, open `Settings` -> `Pages`.
3. Under `Build and deployment`, set `Source` to `GitHub Actions`.
4. Push to `main` or run the `Deploy web app to GitHub Pages` workflow manually.

The workflow sets the Vite base path automatically to `/<repo-name>/` so project
pages like `https://<username>.github.io/<repo-name>/` work without extra edits.
