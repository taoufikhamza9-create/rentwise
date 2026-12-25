# RentWise logo kit

- `web/` has the files for the app. Its folders match the `web/` folder of the project.
- `logo/` has every version of the logo, and the pattern, as SVG and PNG. They are for slides, reports, cards and social media.
- `rentwise-brand-guidelines.pdf` has the rules: colors, sizes, spacing, what to avoid.

## Put the logo in the app

No new package is needed. This was tested on a copy of the project (Next.js 16.5): the build and the lint both pass.

**1. Copy the files.** Open the `web` folder of this kit, select `src` and `public`, and copy them into the `web` folder of the project. Windows asks about one file that already exists, `favicon.ico`. Choose to replace it.

Next.js finds the browser tab icon, the phone icon and the social preview by their file names. There is nothing to write for them.

**2. Show the new logo on the pages.** Open `web/src/components/ui.tsx`.

Add this line next to the other imports at the top:

```tsx
import Image from "next/image";
```

Then replace the whole `Logo` function, and the comment above it, with this:

```tsx
// Logo (charte graphique) : version sans slogan. En-tête de l'application et page de connexion.
export function Logo() {
  return <Image src="/logo/rentwise-name-color.svg" alt="RentWise" width={175} height={36} loading="eager" />;
}
```

The header and the login page both use this function, so they change together.

**3. Check it.** In the `web` folder, run `npm run dev` and open http://localhost:3000. If the tab still shows the old icon, press Ctrl+F5.

**4. Send it.** Work on a new branch, add an entry at the top of `docs/journal.md`, then open the pull request.

## Which file to use

| You need | File |
| --- | --- |
| Header, login page, email | `rentwise-name-color` |
| The same on a dark background | `rentwise-name-dark` |
| Slides, report, poster | `rentwise-full-color` or `rentwise-full-dark` |
| A square or narrow space | `rentwise-stacked-color` or `rentwise-stacked-dark` |
| Avatar, or the name is already nearby | `rentwise-symbol-color` or `rentwise-symbol-dark` |
| One-color printing | any file ending in `-black` |
| Teal or photo background | any file ending in `-white` |
| A background for a card, a cover or a slide | `rentwise-pattern-light` or `rentwise-pattern-dark` |

Use the SVG when you can. Use the PNG where SVG is refused.

## The pattern

The pattern SVG is one tile that repeats with no visible seam. The PNG is a large ready-made background (3744 x 2080 px). Keep the logo on a plain area, never on top of the pattern.

To use it on a page, copy the SVG into `web/public/logo/` and add this CSS:

```css
background: url("/logo/rentwise-pattern-light.svg") 0 0 / 468px 208px;
```

## What is in `web/`

| File | Role |
| --- | --- |
| `src/app/favicon.ico` | Browser tab icon (16, 32 and 48 px) |
| `src/app/icon.svg` | Browser tab icon for recent browsers |
| `src/app/apple-icon.png` | iPhone and iPad home screen (180 px) |
| `src/app/manifest.webmanifest` | Name, colors and icons for Android |
| `src/app/opengraph-image.png` and `.alt.txt` | Preview when a link is shared (1200 x 630 px), and its description |
| `public/icons/` | Android icons (192 px, 512 px and a version with wider margins) |
| `public/logo/` | Logos for the pages, in color and dark |
