# Basting Stitch Studio

Static React + Pyodide frontend for the `basting-stitch` Python package.

## Development

```bash
npm install
npm run dev
```

The `predev` hook bundles the browser-side Python runtime and builds local wheels for:

- `basting-stitch`
- `pyembroidery`

## Production build

```bash
npm run build
```

The compiled static site lands in `web/dist`.
