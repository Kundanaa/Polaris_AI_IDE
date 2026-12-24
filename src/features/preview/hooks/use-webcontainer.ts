import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { WebContainer } from "@webcontainer/api";
import { buildFileTree, getFilePath } from "../utils/file-tree";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";
import { Settings } from "lucide-react";
import { useFiles } from "@/features/projects/hooks/use-files";

let webcontainerInstance: WebContainer | null = null;
let bootPromise: Promise<WebContainer> | null = null;

// Helper to write binary files from Convex Storage into WebContainer
const writeBinaryFiles = async (
    container: WebContainer,
    files: NonNullable<ReturnType<typeof useFiles>>
) => {
    const filesMap = new Map(files.map((f) => [f._id, f]));
    const binaryFiles = files.filter(
        (f) => f.type === "file" && f.storageId && f.url
    );

    await Promise.all(
        binaryFiles.map(async (file) => {
            try {
                const response = await fetch(file.url!);
                const buffer = await response.arrayBuffer();
                const filePath = getFilePath(file, filesMap);

                // Ensure parent folder (e.g. "src/assets") exists before writing
                const dir = filePath.split("/").slice(0, -1).join("/");
                if (dir) {
                    await container.fs.mkdir(dir, { recursive: true });
                }

                await container.fs.writeFile(filePath, new Uint8Array(buffer));
            } catch (err) {
                console.error(`Failed to mount binary file ${file.name}:`, err);
            }
        })
    );
};


const getWebContainer = async (): Promise<WebContainer> => {
    if (webcontainerInstance) {
        return webcontainerInstance;
    }
    if (!bootPromise) {
        bootPromise = WebContainer.boot({ coep: "credentialless" });
    }
    webcontainerInstance = await bootPromise;
    return webcontainerInstance;
}

const teardownWebContainer = () => {
    if (webcontainerInstance) {
        webcontainerInstance.teardown();
        webcontainerInstance = null;
    }
    bootPromise = null;
};

interface UseWebContainerProps {
    projectId: Id<"projects">;
    enabled: boolean;
    settings?: {
        installCommand?: string;
        devCommand?: string;
    };
};

export const useWebContainer = ({
    projectId,
    enabled,
    settings,
}: UseWebContainerProps) => {

    const [status, setStatus] = useState<"idle" | "booting" | "installing" | "running" | "error">("idle");
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [restartKey, setRestartKey] = useState<number>(0);
    const [terminalOutput, setTerminalOutput] = useState<string>("")
    const containerRef = useRef<WebContainer | null>(null);
    const hasStartedRef = useRef(false);

    const files = useFiles(projectId);

    useEffect(() => {
        if (!enabled || !files || files.length === 0 || hasStartedRef.current) {
            return;
        }
        hasStartedRef.current = true;
        const start = async () => {
            try {
                setStatus("booting");
                setError(null);
                setTerminalOutput("");
                const appendOutput = (data: string) => {
                    setTerminalOutput((prev) => prev + data);
                };

                const container = await getWebContainer();
                containerRef.current = container;

                const fileTree = buildFileTree(files);
                await container.mount(fileTree);
                await writeBinaryFiles(container, files);

                container.on("server-ready", (_port, url) => {
                    setPreviewUrl(url);
                    setStatus("running");
                });
                setStatus("installing");
                const installCmd = settings?.installCommand || "npm install";
                const [installBin, ...installArgs] = installCmd.split(" ");
                appendOutput(`$ ${installCmd}\n`);
                const installProcess = await container.spawn(installBin, installArgs);
                installProcess.output.pipeTo(new WritableStream({
                    write(data) {
                        appendOutput(data);
                    },
                }));
                const installExitCode = await installProcess.exit;
                if (installExitCode !== 0) {
                    throw new Error(`${installCmd} failed with code ${installExitCode}`);
                }
                const devCmd = settings?.devCommand || "npm run dev";
                const [devBin, ...devArgs] = devCmd.split(" ");
                appendOutput(`\n$ ${devCmd}\n`);
                const devProcess = await container.spawn(devBin, devArgs);
                devProcess.output.pipeTo(new WritableStream({
                    write(data) {
                        appendOutput(data);
                    },
                }));
            } catch (error) {
                setError(error instanceof Error ? error.message : "Unknown Error");
                setStatus("error");
            }
        };
        start();
    }, [
        enabled,
        files,
        restartKey,
        settings?.devCommand,
        settings?.installCommand,
    ]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container || !files || status !== "running"
        ) return;
        const filesMap = new Map(files.map((f) => [f._id, f]));
        for (const file of files) {
            if (file.type !== "file" || file.storageId || !file.content) continue;
            const filePath = getFilePath(file, filesMap);
            container.fs.writeFile(filePath, file.content);
        }
        writeBinaryFiles(container, files);
    }, [files, status]);

    useEffect(() => {
        if (!enabled) {
            hasStartedRef.current = false;
            setStatus("idle");
            setPreviewUrl(null);
            setError(null);
        }
    }, [enabled]);

    const restart = useCallback(() => {
        teardownWebContainer();
        containerRef.current = null;
        hasStartedRef.current = false;
        setStatus("idle");
        setPreviewUrl(null);
        setError(null);
        setRestartKey((k) => k + 1);
    }, []);

    return {
        status,
        previewUrl,
        error,
        restart,
        terminalOutput,
    };
};