<div align="center">
  <img src="./public/favicon.svg" alt="InkScript Logo" width="72" height="72" />
  <h1>InkScript</h1>
  <p>Convert typed notes and Markdown into clean, realistic handwritten notebook pages.</p>
</div>

---

## About

I built **InkScript** to turn digital text into natural-looking handwritten A4 sheets without the usual alignment issues or slow rendering.

You can paste notes directly from ChatGPT, Notion, or Google Docs, tweak the pen style and page lines in real time, and export print-ready PNGs or a full A4 PDF.

## What It Does

- **Live Sheet Preview & Pop-Up View** — Edit directly on the notebook sheet, or open it in a larger pop-up view for comfortable writing.
- **Direct Canvas 2D Export** — Renders crisp, high-resolution pages (up to 6× scale) with text aligned to the ruled lines.
- **Custom Stencil & Margins** — Toggle the top margin, left margin, and ruled lines independently. Adjust line spacing without breaking text alignment.
- **Natural Handwriting Controls** — Pick from multiple handwriting fonts (or upload your own `.ttf`/`.otf`), including Noto Sans Devanagari for Unicode Hindi, switch ink colors, and fine-tune font size, word gap, and letter gap.
- **Diagram Upload & Sketch Pad** — Drop in existing diagram images (with an option to tint lines to match your pen ink) or draw a quick sketch.
- **Smart Paste & PDF Export** — Preserves headings, bold/underlined text, and bullet points when pasting, and exports everything as a clean A4 PDF.

## Rendering pipeline

```mermaid
flowchart LR
    INPUT["Typed or pasted content"] --> EDIT["Editable HTML and Markdown formatting"]
    EDIT --> LAYOUT["Browser layout and font metrics"]
    LAYOUT --> PAGES["Measured page blocks and pagination"]
    PAGES --> CANVAS["Canvas 2D: rules, text and images"]
    CANVAS --> PNG["PNG pages"]
    PNG --> PDF["A4 PDF with jsPDF"]
```

The editor uses browser layout to wrap text. The renderer measures the rendered text and page geometry, uses font metrics to position baselines on the ruled grid, and draws the paper, text and supported images onto Canvas 2D. For multi-page output it measures blocks against available sheet height, attempts to keep headings with content and moves tables or code blocks to a new page where possible; long prose can be split. Very large individual blocks may still exceed a page, so review the generated pages before exporting.

The renderer waits for fonts to load and uses the selected font for measurement and drawing. You can upload a TTF or OTF font; appearance and coverage depend on that font and your browser. The Hindi option supports Unicode Devanagari, not automatic conversion from legacy Kruti Dev encoding. Export resolution is controlled by the canvas scale, up to 6×; higher scales use more memory. PNG pages are embedded into A4 PDF pages by jsPDF, so the PDF contains rendered page images rather than searchable text.

### Formatting example

| Input | Intended page result |
| --- | --- |
| `# Chapter` | Heading on the notebook sheet |
| `**Key point**` | Short bold emphasis |
| `__Important__` | Underlined text |
| `- First item` | Bulleted item |

Smart paste recognizes supported Markdown and rich-text structure, including headings, lists and emphasis. Long bold spans may be normalized to regular weight, and complex source formatting may not be preserved exactly. Check the preview before export.

## Tech Stack

- **React 19** + **TypeScript**
- **Vite** + **Tailwind CSS v4**
- **HTML5 Canvas 2D** + **jsPDF**

## Run Locally

Requires **Node.js 18+**.

```bash
git clone https://github.com/kuberbassi/inkscript.git
cd inkscript

# Install dependencies
npm install

# Start the dev server (http://localhost:3000)
npm run dev

# Build for production
npm run build
```

## License

InkScript's original code is licensed under AGPL-3.0-only. Third-party fonts, icons, and packages retain their own licenses and notices; see [ATTRIBUTION.md](./ATTRIBUTION.md). Noto Sans Devanagari is licensed under the SIL Open Font License 1.1 and is loaded from Google Fonts.

### Hindi input

The Hindi font option uses Unicode Devanagari. Legacy Kruti Dev keyboard-encoded text is not converted automatically; convert it to Unicode before pasting.



Copyright © 2026 Kuber Bassi. Original project source code is licensed under the [GNU Affero General Public License v3.0 only](LICENSE). Third-party components and assets retain their own licenses and notices.
