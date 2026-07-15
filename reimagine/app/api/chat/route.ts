import { generateText } from "ai";
import { checkRateLimit, clientIdentifier, moderateText, securityHeaders } from "@/lib/security";

type IncomingMessage = { role?: string; content?: string };

const FALLBACK_QUESTIONS = [
  "What style are you drawn to—coastal, modern, tropical, traditional, or something else?",
  "What investment range should I design around: refresh, mid-range upgrade, or premium transformation?",
  "Should I prioritize hurricane-ready or low-maintenance features in the concept?",
  "Any must-have features, colors, materials, or things you definitely want to avoid?",
];

export async function POST(request: Request) {
  const rate = checkRateLimit(`chat:${clientIdentifier(request)}`, 20);
  if (!rate.allowed) {
    return Response.json({ error: "Too many messages. Please pause for a minute." }, { status: 429, headers: securityHeaders(0) });
  }

  try {
    const body = (await request.json()) as { messages?: IncomingMessage[] };
    const messages = (body.messages ?? []).slice(-12);
    const last = moderateText(messages.at(-1)?.content ?? "");
    if (!last.safe) {
      return Response.json({ error: "That request can’t be used for a home-design visualization." }, { status: 400, headers: securityHeaders(rate.remaining) });
    }

    const safeMessages = messages
      .map((message) => ({ role: message.role === "assistant" ? "assistant" as const : "user" as const, content: moderateText(message.content ?? "").clean }))
      .filter((message) => message.content);

    if (process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN) {
      const { text } = await generateText({
        model: process.env.REIMAGINE_CHAT_MODEL || "openai/gpt-5-mini",
        system: "You are the concise, warm design guide for Reimagine, a SWFL home-services visualization tool. Ask exactly one useful clarifying question at a time. Cover space type, style, budget tier, hurricane resilience/maintenance, and must-have features. Users may combine named style presets, request a custom style, or refine concepts from an earlier generation; acknowledge those choices and incorporate refinements into the evolving brief. Never request names, addresses, contact details, or other PII. After enough context, say the concept is ready and invite the user to generate their chosen number of variations. Keep replies under 45 words.",
        messages: safeMessages,
        maxOutputTokens: 100,
      });
      return Response.json({ message: text }, { headers: securityHeaders(rate.remaining) });
    }

    const userCount = safeMessages.filter((message) => message.role === "user").length;
    const message = userCount >= 5
      ? "Perfect—I have enough to create tailored variations. Choose how many you want, add any final style or refinement, then generate when you’re ready."
      : FALLBACK_QUESTIONS[Math.min(Math.max(userCount - 1, 0), FALLBACK_QUESTIONS.length - 1)];
    return Response.json({ message, demo: true }, { headers: securityHeaders(rate.remaining) });
  } catch {
    return Response.json({ error: "I couldn’t process that message. Please try again." }, { status: 400, headers: securityHeaders(rate.remaining) });
  }
}
