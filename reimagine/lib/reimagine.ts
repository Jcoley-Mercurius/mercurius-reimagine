export type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  content: string;
};

export type Variation = {
  id: string;
  assetId?: string;
  name: string;
  description: string;
  imageUrl: string;
  filter?: string;
  saved?: boolean;
  projectId?: string;
};

export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export const STARTER_MESSAGE: ChatMessage = {
  id: "welcome",
  role: "assistant",
  content:
    "I’ll help shape a design that feels right for your space and for Southwest Florida. What kind of space are we reimagining?",
};

export const QUICK_REPLIES = ["Living room", "Pool area", "Backyard", "Kitchen"];
export const STYLE_PRESETS = [
  "Modern",
  "Coastal",
  "Tropical",
  "Hurricane-Resistant",
  "Luxury",
  "Low-Maintenance",
];

export function validateImage(file: File) {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
    return "Please choose a JPG, PNG, or WebP image.";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "That image is over 10 MB. Please choose a smaller file.";
  }
  return null;
}

const MOCK_PROFILES = [
  { name: "Coastal Calm", description: "Airy neutrals, sun-washed texture, and relaxed Gulf Coast character.", filter: "saturate(.82) brightness(1.1) contrast(.94) hue-rotate(-8deg)" },
  { name: "Modern Tropic", description: "Crisp contrast, lush color, and a refined indoor-outdoor feel.", filter: "saturate(1.28) contrast(1.08) brightness(1.02) hue-rotate(5deg)" },
  { name: "Storm-Smart Retreat", description: "A resilient, low-maintenance direction made for the SWFL climate.", filter: "saturate(.95) contrast(1.14) brightness(.94) sepia(.08)" },
  { name: "Quiet Luxury", description: "Elevated natural materials, restrained color, and polished detailing.", filter: "saturate(.72) contrast(1.08) brightness(1.08) sepia(.12)" },
  { name: "Sunset Contemporary", description: "Warm architectural contrast with a sophisticated, welcoming finish.", filter: "saturate(1.1) contrast(1.12) brightness(1.02) sepia(.16)" },
  { name: "Fresh Florida", description: "Bright, practical, and easy-care choices for everyday coastal living.", filter: "saturate(1.16) brightness(1.12) contrast(.9) hue-rotate(-3deg)" },
];

export function buildMockVariations(imageUrl: string, count: number, styles: string[]): Variation[] {
  return Array.from({ length: count }, (_, index) => {
    const profile = MOCK_PROFILES[index % MOCK_PROFILES.length];
    const requestedStyle = styles[index % Math.max(styles.length, 1)];
    return {
      id: crypto.randomUUID(),
      name: requestedStyle ? `${requestedStyle} Study ${index + 1}` : profile.name,
      description: requestedStyle ? `A tailored ${requestedStyle.toLowerCase()} interpretation of your complete design brief.` : profile.description,
      imageUrl,
      filter: profile.filter,
    };
  });
}
