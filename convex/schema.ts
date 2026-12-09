import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
    projects: defineTable({
        name: v.string(),
        ownerId: v.string(),
        updatedAt: v.number(),
        importStatus: v.optional(v.union(v.literal("importing"), v.literal("failed"), v.literal("completed"),)),
        exportStatus: v.optional(v.union(v.literal("exporting"), v.literal("failed"), v.literal("completed"),
            v.literal("cancelled"),)),
        exportRepoUrl: v.optional(v.string()),
    }).index("byOwner", ["ownerId"]),
})