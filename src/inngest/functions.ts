import { inngest } from "./client";
import { google } from "@ai-sdk/google";
import { generateText } from "ai";

export const demoGenerate = inngest.createFunction(
    { id: "demo-generate", triggers: [{ event: "test/generate" }] },
    async ({ step }) => {
        await step.run("generate-text", async () => {
            return await generateText({
                model: google('gemini-3.5-flash-lite'),
                prompt: 'Write a vegetarian lasagna recipe for 4 people.',
            });
        });
    },
);