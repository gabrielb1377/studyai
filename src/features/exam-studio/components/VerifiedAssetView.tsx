"use client";

import { useEffect, useState } from "react";
import { AlertCircle, FileAudio, FileImage, FileVideo } from "lucide-react";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { AssetRef } from "../contracts";
import { ExamStudioClient } from "../ExamStudioClient";

export function VerifiedAssetView({
  asset,
  ownerId,
}: {
  asset: AssetRef;
  ownerId: string;
}) {
  const [state, setState] = useState<{ url?: string; unavailable?: string; loading: boolean }>({ loading: true });

  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setState({ loading: true });
    void ExamStudioClient.fetchVerifiedAssetUrl(asset, op)
      .then((res) => {
        if (!active || op.signal.aborted) {
          if ("url" in res) URL.revokeObjectURL(res.url);
          return;
        }
        if ("url" in res) {
          objectUrl = res.url;
          setState({ url: res.url, loading: false });
        } else {
          setState({ unavailable: res.unavailable, loading: false });
        }
      })
      .catch(() => {
        if (active && !op.signal.aborted) {
          setState({ unavailable: "Não foi possível carregar o anexo.", loading: false });
        }
      })
      .finally(() => op.release());

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset, ownerId]);

  const Icon = asset.kind === "image" ? FileImage : asset.kind === "audio" ? FileAudio : FileVideo;

  if (state.loading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span>Verificando anexo…</span>
      </div>
    );
  }

  if (state.unavailable || !state.url) {
    return (
      <div role="status" className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
        <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
        <span>{state.unavailable ?? "Anexo indisponível."} ({asset.alternative || "Sem descrição"})</span>
      </div>
    );
  }

  if (asset.kind === "image") {
    return (
      <figure className="space-y-1 rounded-lg border bg-background p-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={state.url} alt={asset.alternative} className="max-h-72 w-auto rounded object-contain" />
        <figcaption className="text-xs text-muted-foreground">{asset.alternative}</figcaption>
      </figure>
    );
  }

  if (asset.kind === "audio") {
    return (
      <div className="space-y-1 rounded-lg border bg-background p-2">
        <audio controls src={state.url} aria-label={asset.alternative} className="w-full" />
        <p className="text-xs text-muted-foreground">{asset.alternative}</p>
      </div>
    );
  }

  return (
    <div className="space-y-1 rounded-lg border bg-background p-2">
      <video controls src={state.url} aria-label={asset.alternative} className="max-h-72 w-full rounded" />
      <p className="text-xs text-muted-foreground">{asset.alternative}</p>
    </div>
  );
}
