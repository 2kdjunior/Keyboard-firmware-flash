---
name: guide-pdf
description: Keep the Soul HE owner guide consistent. Use when guide/Soul-HE-guide.md, guide/Soul-HE-guide.pdf, guide pictures, version numbers, stock-backup wording, or “Not tried on a real one yet” text change. The Markdown and the PDF should stay consistent.
---

# Guide and PDF

Owners read `guide/Soul-HE-guide.md` and `guide/Soul-HE-guide.pdf`. The README links both. Those two files should say the same things.

The Markdown is the source. The PDF is printed from it by `source/tools/guide_pdf.cjs` with Chromium (Playwright). Pictures are `guide/images/*.webp`. `source/tools/guide_shots.cjs` remakes those pictures from pretend keyboards. A missing picture stops the PDF build.

## When to use

- Any edit to `guide/Soul-HE-guide.md`
- A version bump (guide header, download name, release notes)
- Coverage or hardware-honesty wording: three real keyboards, **Not tried on a real one yet**
- Stock-backup or “Can I go back?” wording
- A new or replaced guide picture
- A PDF that looks older than the Markdown

## Keep them in step

After the Markdown (or its pictures) changes, rebuild from `source/`:

```
node tools/guide_shots.cjs && node tools/guide_pdf.cjs
```

If only the prose changed and every picture the Markdown names already exists, `node tools/guide_pdf.cjs` is enough. Run the shots script when a picture is missing or the UI the picture shows has changed.

Do not hand-edit the PDF. Do not leave a Markdown change unprinted.

## What must match

Compare Markdown and PDF (extract PDF text if you can) for at least:

- Title and version line (`This guide is for **Soul HE 4.1**.` until the next release)
- The **Not tried on a real one yet** warning, and the three real keyboards: MadLions MAD68 HE Limited, MadLions MAD Light 60 HE, Attack Shark X68 HE (case opened once)
- The “Can I go back?” table
- Backup folder `Documents\Soul HE\stock-backup`, and the rule that a failed save stops the write
- RongYuan “no file found” / **no way back** / asks twice
- Section “Put the stock firmware back”
- Picture filenames the Markdown references (`images/NN-….webp`)

`source/tools/guide_pdf.cjs` only understands the Markdown the guide already uses: headings, one nested list level, tables, quotes, pictures, bold, italic, code, and links. New syntax can vanish or break in the PDF. Prefer the existing guide style.

## Honesty rules for guide text

- Untried boards stay **Not tried on a real one yet**. Pretend keyboards and emulators are not a real keyboard.
- Do not add flash bypass, exploit, or unsigned-firmware install steps to the guide or the PDF.
- Do not put maker stock firmware files in the repository. The guide already points owners at their own `stock-backup` folder.
- Keep the owner voice: plain words, one step at a time, say how to go back before a write.

## After a rebuild

- Confirm `guide/Soul-HE-guide.pdf` was rewritten
- Spot-check the PDF for the warning, the way-back table, and the current version
- If PDF text extraction is unavailable, open the PDF and read those sections
- Commit the Markdown, pictures, and PDF together when they belong to the same change
