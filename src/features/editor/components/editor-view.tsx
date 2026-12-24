import { useFile, useUpdateFile } from "@/features/projects/hooks/use-files";
import { Id } from "../../../../convex/_generated/dataModel";
import { useEditor } from "../hooks/use-editor";
import { FileBreadcrumbs } from "./file-breadcrumbs";
import { TopNavigation } from "./top-navigation";
import Image from "next/image";
import { CodeEditor } from "./code-editor";
import { useEffect, useRef } from "react";
import { AlertTriangleIcon } from "lucide-react";

const DEBOUNCE_MS = 1500;

export const EditorView = ({ projectId }: { projectId: Id<"projects"> }) => {
    const { activeTabId } = useEditor(projectId);
    const activeFile = useFile(activeTabId);
    const updateFile = useUpdateFile();
    const timeoutRef = useRef<NodeJS.Timeout | null>(null);

    const isImage = /\.(png|jpe?g|gif|webp|svg)$/i.test(activeFile?.name ?? "");
    const isPdf = /\.pdf$/i.test(activeFile?.name ?? "");
    const isActiveFileText = Boolean(activeFile && !activeFile.storageId);

    useEffect(() => {
        return () => {
            if (timeoutRef.current) {
                clearTimeout(timeoutRef.current);
            }
        };
    }, [activeTabId]);

    return (
        <div className="h-full flex flex-col">
            <div className="flex items-center">
                <TopNavigation projectId={projectId} />
            </div>
            {activeTabId && <FileBreadcrumbs projectId={projectId} />}
            <div className="flex-1 min-h-0 bg-background">
                {!activeFile ? (
                    <div className="size-full flex items-center justify-center">
                        <Image src="/logo-alt.png" alt="Polaris" width={50} height={50} className="opacity-25" />
                    </div>
                ) : isActiveFileText ? (
                    <CodeEditor
                        key={activeFile._id}
                        fileName={activeFile.name}
                        initialValue={activeFile.content}
                        onChange={(content: string) => {
                            if (timeoutRef.current) {
                                clearTimeout(timeoutRef.current);
                            }
                            timeoutRef.current = setTimeout(() => {
                                updateFile({ id: activeFile._id, content });
                            }, DEBOUNCE_MS);
                        }}
                    />
                ) : isImage && activeFile.url ? (
                    <div className="size-full flex items-center justify-center p-4 overflow-auto">
                        <img
                            src={activeFile.url}
                            alt={activeFile.name}
                            className="max-w-full max-h-full object-contain"
                        />
                    </div>
                ) : isPdf && activeFile.url ? (
                    <iframe
                        src={activeFile.url}
                        className="size-full border-0"
                        title={activeFile.name}
                    />
                ) : (
                    <div className="size-full flex items-center justify-center">
                        <div className="flex flex-col items-center gap-2.5 max-w-md text-center">
                            <AlertTriangleIcon className="size-10 text-yellow-500" />
                            <p className="text-sm">
                                This file format cannot be previewed in the editor.
                            </p>
                            {activeFile.url && (
                                <a
                                    href={activeFile.url}
                                    download={activeFile.name}
                                    className="mt-2 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded"
                                >
                                    Download File
                                </a>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};