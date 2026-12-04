# Foldform

Foldform turns one subject from a photo into a stylized 3D paper model. Rotate the assembled model, play or step through the folding sequence, then download a print kit with cut sheets and illustrated instructions.

## Run locally

Requires Node.js 22.12 or later.

```sh
npm ci --include=dev
cp .env.example .env
npm run dev
```

Open http://127.0.0.1:4173. The built-in kits work without credentials.

For custom photos, set these variables in the server's environment or the local `.env` file and restart:

| Variable | Value |
| --- | --- |
| `VISION_BASE_URL` | OpenAI-compatible API base, including its API prefix, e.g. `https://your-provider.example/v1`. A full `/chat/completions` URL also works. |
| `VISION_MODEL` | Model ID for a vision-capable chat model. |
| `VISION_API_KEY` | Server-side API key. |

The server sends a resized JPEG to the configured provider for subject detection and again for model planning. Images are processed in memory. The API key is read by the server and the browser receives only a flag indicating whether vision is configured.

Custom photo kits trace the selected subject in the original image and print the matching photo colors and details directly on the front. They do not require a preset object type. The front follows the photographed pose; side walls and a simple back approximate surfaces the photo cannot show. Occluding objects over the subject can remain in the printed image. Foldform tries a single connected cutout first and can use a few larger cutouts when one is impractical. The server validates the fold pattern before showing it or exporting an A4 or US Letter PDF. Subjects with thin projections, holes, or heavily obscured features may be simplified or need a different view. Existing sample kits retain their original designs.

## Print and assemble

Pick A4 or US Letter and download the PDF. Print at actual size (100%) and measure the 50 mm scale bar. The kit uses a single scale across every sheet. Cut solid lines, score dashed lines, and tuck each glue tab behind its matching numbered edge. Join the closed parts in guide order by matching their A-labels and dotted contact outlines.

## Build and verify

```sh
npm test
npm run typecheck
npm run build
npm start
```

`npm start` serves the built frontend and the API on the same origin. Both server commands use `HOST` and `PORT` when provided.

The automated tests upload the sample pet, object and landmark photographs to a local OpenAI-compatible fixture server. They check subject selection, invalid-plan recovery, shared folding and attachment geometry, and PDF output on both paper sizes. Real-provider verification needs credentials for that provider.
