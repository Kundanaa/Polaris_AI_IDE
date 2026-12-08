import { firecrawl } from "@/lib/firecrawl";
import { inngest } from "./client";
import { google } from "@ai-sdk/google";
import { generateText } from "ai";

const URL_REGEX = /https?:\/\/[^\s]+/g;

export const demoGenerate = inngest.createFunction(
    { id: "demo-generate", triggers: [{ event: "test/generate" }] },
    async ({ event, step }) => {
        const { prompt } = event.data as { prompt: string; };
        const urls = await step.run("extract-urls", async () => {
            return prompt.match(URL_REGEX) || [];
        }) as string[];
        const scrapedContent = await step.run("scape-urls", async () => {
            const results = await Promise.all(
                urls.map(async (url) => {
                    const result = await firecrawl.scrape(url,
                        { formats: ["markdown"] },
                    );
                    return result.markdown ?? null;
                })
            );
            return results.filter(Boolean).join("\n\n");
        });
        const finalPrompt = scrapedContent ? `Context:\n:\n${scrapedContent}\n\nQuestion:${prompt}` : prompt;
        await step.run("generate-text", async () => {
            return await generateText({
                model: google('gemini-3.5-flash-lite'),
                prompt: finalPrompt,
                experimental_telemetry: {
                    isEnabled: true,
                    recordInputs: true,
                    recordOutputs: true,
                },
            });
        });
    },
);

export const demoError = inngest.createFunction(
    { id: "demo-error", triggers: [{ event: "demo/error" }] },
    async ({ step }) => {
        await step.run("fail", async () => {
            throw new Error("Inngest error: Background job failed!");
        });
    },
);