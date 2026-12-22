import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { Id, Doc } from "../../../../convex/_generated/dataModel";
import { useAuth } from "@clerk/nextjs";

export const useProject = (projectId: Id<"projects">) => {
    return useQuery(api.projects.getbyId, { id: projectId });
};

export const useProjects = () => {
    return useQuery(api.projects.get);
};

export const useProjectsPartial = (limit: number) => {
    return useQuery(api.projects.getPartial, { limit });
};

export const useCreateProject = () => {
    // const { userId } = useAuth();
    return useMutation(api.projects.create).withOptimisticUpdate((localStore, args) => {
        const existingProjects = localStore.getQuery(api.projects.get);
        if (existingProjects !== undefined) {
            const now = Date.now();
            const newProject = {
                _id: crypto.randomUUID() as Id<"projects">,
                _creationTime: now,
                name: args.name,
                ownerId: "anonymous",
                updatedAt: now,
            };
            localStore.setQuery(api.projects.get, {}, [newProject, ...existingProjects]);
        }
    });
}

export const useRenameProject = () => {
    // const { userId } = useAuth();
    return useMutation(api.projects.rename).withOptimisticUpdate((localStore, args) => {
        const existingProject = localStore.getQuery(api.projects.getbyId, {
            id: args.id,
        });
        if (existingProject !== undefined && existingProject !== null) {

            localStore.setQuery(api.projects.getbyId, { id: args.id, }, {
                ...existingProject,
                name: args.name,
                updatedAt: Date.now(),
            });
        }
        const existingProjects = localStore.getQuery(api.projects.get);
        if (existingProjects !== undefined) {
            localStore.setQuery(api.projects.get, {}, existingProjects.map((project) => {
                return project._id == args.id ? { ...project, name: args.name, updatedAt: Date.now() } : project
            })
            );
        }
    });
};

export const useUpdateProjectSettings = () => {
    return useMutation(api.projects.updateSettings);
};