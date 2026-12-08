// POST localhost:3000/api/demo/blocking
import { google } from "@ai-sdk/google";
import { generateText } from "ai";


export async function POST() {
    const response = await generateText({
        model: google('gemini-3.5-flash-lite'),
        prompt: 'Write a vegetarian lasagna recipe for 4 people.',
        experimental_telemetry: {
            isEnabled: true,
            recordInputs: true,
            recordOutputs: true,
        },
    });
    return Response.json({ response });
};