# BuildEstimate Nigeria - Professional Building Materials Estimator

**Version:** 2.5 - Deployment Ready (June 2026)

A professional, Nigeria-focused building materials quantity and cost estimator built for contractors, self-builders, developers, and Quantity Surveyors.

## Features

- **Accurate Nigerian Standard Calculations** — Uses local block sizes, mixes, soil types, and common Nigerian construction practices.
- **Professional QS Summary** — Automatically calculates Preliminaries, Contingency, VAT, Profit/Markup, and Grand Total.
- **User-Controlled Unit Prices** — Enter your own prices for maximum accuracy.
- **Drawing Takeoff (Beta)** — Upload PDF floor plans, set scale, measure lengths/areas/counts, and link to BOQ items.
- **Full PDF & Excel Export** — Professional reports with complete QS breakdown.
- **Mobile-Friendly PWA** — Works well on phones and tablets.
- **Collapsible Interface & Reset Options** — Clean and user-friendly.

## Tech Stack

- Pure HTML + CSS + JavaScript (No backend required)
- PDF.js (for Drawing Takeoff)
- jsPDF + SheetJS (for PDF & Excel export)
- Chart.js (for cost pie chart)
- PWA ready (manifest + service worker)

## Deployment Instructions

### Option 1: Vercel (Recommended - Easiest)

1. Push the folder to a GitHub repository.
2. Go to [vercel.com](https://vercel.com) → New Project.
3. Import your GitHub repo.
4. Vercel will auto-detect it's a static site.
5. Deploy.

### Option 2: Netlify

1. Drag and drop the entire `buildestimate-v2` folder into [netlify.com/drop](https://app.netlify.com/drop).
2. Or connect via Git for continuous deployment.

### Option 3: GitHub Pages

1. Push the folder to GitHub.
2. Go to repository **Settings → Pages**.
3. Select the branch and `/ (root)` folder.
4. Save.

## Important Notes Before Going Live

- **Paystack Public Key**: Replace the placeholder key in `app.js` with your real Paystack public key.
- **Drawing Takeoff**: Works best on desktop/laptop due to precision needed for measurements.
- **Prices**: All unit prices are user-input for accuracy (no prefilled prices).

## Folder Structure

```
buildestimate-v2/
├── index.html          # Main application
├── app.js              # Core logic + calculations
├── style.css           # Styling
├── manifest.json       # PWA manifest
├── sw.js               # Service worker for PWA
└── README.md           # This file
```

## Support

This tool was built to help Nigerian professionals produce faster, more accurate preliminary estimates while following local building standards.

For production use, always have estimates reviewed by a registered Quantity Surveyor.

---

**Built with ❤️ for Nigerian Construction Professionals**