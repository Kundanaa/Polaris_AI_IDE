import { inngest } from "@/inngest/client";
import { Id } from "../../../../convex/_generated/dataModel";
import { NonRetriableError } from "inngest";
import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { CODING_AGENT_SYSTEM_PROMPT, TITLE_GENERATOR_SYSTEM_PROMPT } from "./constants";
import { DEFAULT_CONVERSATION_TITLE } from "../../../../convex/constants";
import { createAgent, createNetwork, gemini, openai } from "@inngest/agent-kit";
import { createReadFilesTool } from "./tools/read-files";
import { createListFilesTool } from "./tools/list-files";
import { success } from "zod";
import { createUpdateFileTool } from "./tools/update-file";
import { createCreateFilesTool } from "./tools/create-files";
import { createCreateFolderTool } from "./tools/create-folder";
import { createRenameFileTool } from "./tools/rename-file";
import { createDeleteFilesTool } from "./tools/delete-files";
import { createScrapeUrlsTool } from "./tools/scrape-urls";

interface MessageEvent {
    messageId: Id<"messages">;
    conversationId: Id<"conversations">;
    projectId: Id<"projects">;
    message: string;
};

export const processMessage = inngest.createFunction(
    {
        id: "process-message",
        triggers: [{ event: "message/sent" }],
        cancelOn: [
            {
                event: "message/cancel",
                if: "event.data.messageId == async.data.messageId",
            },
        ],
        onFailure: async ({ event, step }) => {
            const { messageId } = event.data.event.data as MessageEvent;
            const internalKey = process.env.POLARIS_CONVEX_INTERNAL_KEY;

            // Update the message with error content
            if (internalKey) {
                await step.run("update-message-on-failure", async () => {
                    await convex.mutation(api.system.updateMessageContent, {
                        internalKey,
                        messageId,
                        content:
                            "My apologies, I encountered an error while processing your request. Let me know if you need anything else!",
                    });
                });
            }
        },
    },
    async ({ event, step }) => {
        const { messageId,
            conversationId,
            projectId,
            message
        } = event.data as MessageEvent;

        const internalKey = process.env.POLARIS_CONVEX_INTERNAL_KEY;

        if (!internalKey) {
            throw new NonRetriableError(
                "POLARIS_CONVEX_INTERNAL_KEY is not configured"
            );
        }

        await step.sleep("wait-for-db-sync", "1s");

        const conversation = await step.run("get-conversation", async () => {
            return await convex.query(api.system.getConversationById, {
                internalKey,
                conversationId,
            });
        });

        if (!conversation) {
            throw new NonRetriableError("Conversation not found");
        }

        const recentMessages = await step.run("get-recent-message", async () => {
            return await convex.query(api.system.getRecentMessages, {
                internalKey,
                conversationId,
                limit: 10,
            });
        });

        let systemPrompt = CODING_AGENT_SYSTEM_PROMPT;

        const contextMessages = recentMessages.filter((msg) => msg._id !== messageId && msg.content.trim() !== "");

        if (contextMessages.length > 0) {
            const historyText = contextMessages.map((msg) => `${msg.role.toUpperCase()}: ${msg.content}`).join("\n\n");

            systemPrompt += `\n\n## Previous Conversation (for context only - do NOT repeat these responses):\n${historyText}\n\n##Current Request:\nRespond ONLY to the user's new message below. Do not repeat or reference your previous responses.`;
        }

        const shouldGenerateTitle = conversation.title === DEFAULT_CONVERSATION_TITLE;

        // await step.run("debug-gemini", async () => {
        //     const key = process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY;
        //     console.log("Loaded Key Prefix:", key ? `${key.slice(0, 8)}...` : "MISSING");

        //     const res = await fetch(
        //         `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${key}`,
        //         {
        //             method: "POST",
        //             headers: { "Content-Type": "application/json" },
        //             body: JSON.stringify({
        //                 contents: [{ parts: [{ text: "Say hi" }] }],
        //             }),
        //         }
        //     );

        //     const data = await res.json();
        //     console.log("Raw Gemini Status:", res.status, JSON.stringify(data));
        //     return { status: res.status, keyPrefix: key?.slice(0, 8), data };
        // });

        if (shouldGenerateTitle) {
            const titleAgent = createAgent({
                name: "title-generator",
                system: TITLE_GENERATOR_SYSTEM_PROMPT,
                model: gemini({
                    model: "gemini-3.5-flash-lite",
                    apiKey: process.env.GOOGLE_API_KEY,
                }),
            });

            const { output } = await titleAgent.run(message, { step });

            const textMessage = output.find((m) => m.type === "text" && m.role === "assistant");

            if (textMessage?.type === "text") {
                const title = typeof textMessage.content === "string" ? textMessage.content.trim() : textMessage.content.map((c) => c.text).join("").trim();

                if (title) {
                    await step.run("update-conversatio-title", async () => {
                        await convex.mutation(api.system.updateConversationTitle, {
                            internalKey,
                            conversationId,
                            title,
                        });
                    });
                }
            }
        }

        const codingAgent = createAgent({
            name: "polaris",
            description: "An expert AI coding assistant",
            system: systemPrompt,
            model: gemini({
                model: "gemini-3.5-flash-lite",
                apiKey: process.env.GOOGLE_API_KEY,
            }),
            tools: [
                createListFilesTool({ projectId, internalKey }),
                createReadFilesTool({ internalKey }),
                createUpdateFileTool({ internalKey }),
                createCreateFilesTool({ projectId, internalKey }),
                createCreateFolderTool({ projectId, internalKey }),
                createRenameFileTool({ internalKey }),
                createDeleteFilesTool({ internalKey }),
                createScrapeUrlsTool(),
            ],
        });

        const network = createNetwork({
            name: "polaris-network",
            agents: [codingAgent],
            maxIter: 20,
            router: ({ network }) => {
                const lastResult = network.state.results.at(-1);
                const hasTextResponse = lastResult?.output.some((m) => m.type === "text" && m.role === "assistant");
                const hasToolCalls = lastResult?.output.some((m) => m.type === "tool_call");

                if (hasTextResponse && !hasToolCalls) {
                    return undefined;
                }
                return codingAgent;
            }
        });

        const result = await network.run(message);
        const lastResult = result.state.results.at(-1);
        const textMessage = lastResult?.output.find((m) => m.type === "text" && m.role === "assistant");
        let assistantResponse = "I processed your request. Let me know if you need anything else!";

        if (textMessage?.type === "text") {
            assistantResponse = typeof textMessage.content === "string" ? textMessage.content : textMessage.content.map((c) => c.text).join("");
        }

        await step.run("update-assistant-message", async () => {
            await convex.mutation(api.system.updateMessageContent, {
                internalKey,
                messageId,
                content: assistantResponse,
            });
        });

        return { success: true, messageId, conversationId };
    },
);
