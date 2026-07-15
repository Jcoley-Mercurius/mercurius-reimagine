# Reimagine™

An interactive, privacy-forward visualization tool for Mercurius Solutions. A homeowner uploads a room, pool, or backyard photo, develops a brief through guided chat, and generates 1–6 shareable visual directions using Grok Imagine or OpenAI.

## Architecture

```text
app/page.tsx
└── components/reimagine-workspace.tsx  Upload, chat, gallery, downloads
    ├── POST /api/chat                   Guided AI design interview
    └── POST /api/generate               Validated image-to-image generation

lib/image-provider.ts                    xAI, OpenAI, Gateway selection/failover
lib/reimagine.ts                         Shared domain types and file rules
lib/security.ts                          Sanitization, safety, rate limits
components/concept-3d-viewer.tsx         Lazy interactive R3F concept stage
```

The optional 3D architecture and production roadmap are documented in [`docs/3d-visualization.md`](docs/3d-visualization.md).
The depth model comparison, integration contract, and hosted-inference plan are documented in [`docs/depth-estimation.md`](docs/depth-estimation.md).

Photos remain in an in-memory browser URL until generation. The API validates the file again, holds it in request memory, sends it directly to the configured provider, and does not write it to disk or application storage. Provider data policies still apply. “My Project” and quote-request integration are simulated with `localStorage`; they store concept/request metadata—not photo data or contact details. Saved concepts offer mock project links and a print-ready brief that users can save as PDF from the browser.

## Image-generation configuration

Copy `.env.example` to `.env.local` and configure one provider. Never prefix API keys with `NEXT_PUBLIC_`.

### xAI / Grok Imagine (recommended default)

```bash
REIMAGINE_IMAGE_PROVIDER=xai
XAI_API_KEY=your_xai_key
XAI_IMAGE_MODEL=grok-imagine-image
```

Grok Imagine supports prompt-driven editing using the uploaded image and native 4:3 output.

### OpenAI

```bash
REIMAGINE_IMAGE_PROVIDER=openai
OPENAI_API_KEY=your_openai_key
OPENAI_IMAGE_MODEL=gpt-image-1.5
```

GPT Image is recommended because Reimagine needs image editing. `dall-e-3` can be configured, but it only creates a standalone image from text and cannot reliably preserve the uploaded space.

### Vercel AI Gateway

```bash
REIMAGINE_IMAGE_PROVIDER=gateway
AI_GATEWAY_API_KEY=your_gateway_key
REIMAGINE_GATEWAY_IMAGE_MODEL=xai/grok-imagine-image
```

Vercel deployments may authenticate Gateway with OIDC. A direct Gateway key is simpler for local development.

### Provider fallback

```bash
REIMAGINE_IMAGE_PROVIDER=xai
REIMAGINE_FALLBACK_PROVIDER=openai
XAI_API_KEY=...
OPENAI_API_KEY=...
REIMAGINE_ALLOW_DEMO_FALLBACK=false
```

If the primary provider fails, generation retries through the configured fallback. Local preview fallback is enabled by default only in development; production requires `REIMAGINE_ALLOW_DEMO_FALLBACK=true` to opt in. Otherwise the API returns a sanitized, retryable error instead of presenting a mock as a real generation.

With `REIMAGINE_IMAGE_PROVIDER=auto`, selection order is xAI, OpenAI, Gateway, then local demo.

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

### Real depth maps

The 3D viewer calls a server-only Depth Anything V2 adapter backed by fal.ai:

```bash
FAL_KEY=your_fal_key
```

When configured, **Add depth** submits the generated concept to `POST /api/depth`, receives a real relative-depth PNG, and feeds it into the textured mesh/point-cloud renderer. Without the key—or when hosted inference fails—the viewer clearly labels and uses the local approximation. The fal key must never use a `NEXT_PUBLIC_` prefix.

To verify locally, start the app, generate a concept, open **View in 3D**, then choose **Add depth**. The scene badge should say `Depth Anything V2`. Server logs include only provider error categories; do not log source images or returned maps.

Quality checks:

```bash
npm run lint
npx tsc --noEmit
npm run build
```

## Production follow-ups

- Replace the in-memory limiter with Vercel KV/Upstash or another durable distributed limiter.
- Add provider moderation for uploaded images in addition to the existing prompt safety screen.
- Confirm provider retention and regional-processing terms against the production privacy policy.
- Move “My Project” persistence and quote requests behind authenticated marketplace APIs.
- Log provider request IDs and error categories, but never raw prompts or customer images.
