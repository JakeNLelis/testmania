import {
  Camera,
  Check,
  Image,
  MessageSquarePlus,
  Monitor,
  Plus,
  Smartphone,
  Tablet,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  type Annotation,
  type DesignReview,
  type ProjectDetail,
  api,
  artifactContentUrl,
} from "../lib/api.js";
import { Badge, Button, Card, EmptyState, Field, Input, ModalDialog, Select, Textarea, statusTone } from "./ui/primitives.js";

export function DesignReviewsView({
  projectDetail,
  onReload,
}: {
  projectDetail: ProjectDetail | null;
  onReload: () => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [review, setReview] = useState<(DesignReview & { annotations: Annotation[] }) | null>(null);
  const [preset, setPreset] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [capturing, setCapturing] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("Pulseboard Responsive Review");
  const [targetUrl, setTargetUrl] = useState("http://127.0.0.1:43199/login");

  const [figmaOpen, setFigmaOpen] = useState(false);
  const [figmaToken, setFigmaToken] = useState("");
  const [figmaFileKey, setFigmaFileKey] = useState("");
  const [figmaNodeId, setFigmaNodeId] = useState("");

  const [pendingPin, setPendingPin] = useState<{ xPercent: number; yPercent: number } | null>(null);
  const [pinBody, setPinBody] = useState("");
  const [pinSeverity, setPinSeverity] = useState<"info" | "warning" | "issue">("info");
  const [approvalNote, setApprovalNote] = useState("");
  const [compareOpacity, setCompareOpacity] = useState(50);

  const reviews = projectDetail?.reviews ?? [];

  useEffect(() => {
    if (!selectedId && reviews[0]) {
      setSelectedId(reviews[0].id);
    }
  }, [reviews, selectedId]);

  const loadReview = async (id: string) => {
    try {
      const res = await api.getReview(id);
      setReview(res.review);
      setApprovalNote(res.review.approvalNote ?? "");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load design review");
    }
  };

  useEffect(() => {
    if (selectedId) void loadReview(selectedId);
    else setReview(null);
  }, [selectedId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectDetail) return;
    try {
      const res = await api.createReview(projectDetail.project.id, { title, targetUrl });
      toast.success("Design review created");
      setCreateOpen(false);
      await onReload();
      setSelectedId(res.review.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create review");
    }
  };

  const handleCapture = async () => {
    if (!review) return;
    setCapturing(true);
    try {
      await api.captureReviewSnapshots(review.id, projectDetail?.accounts[0]?.id);
      toast.success("Captured Desktop, Tablet, and Mobile responsive snapshots");
      await loadReview(review.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Responsive capture failed");
    } finally {
      setCapturing(false);
    }
  };

  const handleReferenceUpload = async (file: File) => {
    if (!review || !projectDetail) return;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
    const base64Data = btoa(binary);
    try {
      const uploaded = await api.uploadArtifact({
        projectId: projectDetail.project.id,
        reviewId: review.id,
        kind: "design_reference",
        filename: file.name,
        contentType: file.type || "image/png",
        base64Data,
      });
      await api.updateReviewReference(review.id, {
        referenceSource: "upload",
        referenceArtifactId: uploaded.artifact.id,
      });
      toast.success("Reference design uploaded");
      await loadReview(review.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload reference image");
    }
  };

  const handleFigmaImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!review) return;
    try {
      await api.importFigmaReference(review.id, {
        figmaToken,
        fileKey: figmaFileKey,
        nodeId: figmaNodeId,
      });
      toast.success("Imported Figma frame reference (token was not stored in browser storage)");
      setFigmaOpen(false);
      setFigmaToken("");
      await loadReview(review.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Figma import failed");
    }
  };

  const activeSnapshot = review?.snapshots.find((s) => s.preset === preset) ?? review?.snapshots[0] ?? null;
  const visibleAnnotations = (review?.annotations ?? []).filter(
    (a) => !activeSnapshot || !a.snapshotId || a.snapshotId === activeSnapshot.id,
  );

  const handleImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPercent = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
    const yPercent = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
    setPendingPin({ xPercent, yPercent });
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!review || !pendingPin) return;
    try {
      await api.createAnnotation(review.id, {
        snapshotId: activeSnapshot?.id ?? null,
        xPercent: pendingPin.xPercent,
        yPercent: pendingPin.yPercent,
        body: pinBody,
        severity: pinSeverity,
      });
      toast.success("Annotation pinned and persisted");
      setPendingPin(null);
      setPinBody("");
      await loadReview(review.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save annotation");
    }
  };

  const handleApproval = async (status: "pending" | "changes_requested" | "approved") => {
    if (!review) return;
    try {
      await api.updateReviewApproval(review.id, status, approvalNote);
      toast.success(`Review marked as ${status}`);
      await loadReview(review.id);
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update approval");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0c1118] m-0">
            Design Reviews & Responsive Previews
          </h1>
          <p className="text-sm text-[#526275] mt-1 mb-0">
            Capture real Desktop, Tablet, and Mobile viewports, compare against uploaded mockups or Figma frames, pin persisted feedback, and track approvals.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} disabled={!projectDetail}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          New Design Review
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card surface="soft" className="lg:col-span-3 space-y-2.5">
          <h2 className="text-sm font-semibold text-[#0c1118] m-0">Reviews ({reviews.length})</h2>
          {reviews.length === 0 ? (
            <EmptyState title="No reviews" description="Create a design review to capture responsive previews." />
          ) : (
            <ul className="space-y-2 list-none p-0 m-0">
              {reviews.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full text-left rounded-2xl p-3 border cursor-pointer ${
                      selectedId === r.id ? "bg-white border-[#0d1015]" : "bg-white/75 border-transparent hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-[#0c1118] truncate">{r.title}</span>
                      <Badge tone={statusTone(r.approvalStatus)}>{r.approvalStatus}</Badge>
                    </div>
                    <p className="text-xs font-mono text-[#526275] truncate mt-1 mb-0">{r.targetUrl}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="lg:col-span-9 space-y-5">
          {!review ? (
            <Card>
              <EmptyState
                title="Select or create a Design Review"
                description="Capture live Desktop, Tablet, and Mobile previews and collaborate with persisted pin annotations."
              />
            </Card>
          ) : (
            <>
              <Card className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-bold text-[#0c1118] m-0">{review.title}</h2>
                      <Badge tone={statusTone(review.approvalStatus)}>{review.approvalStatus}</Badge>
                    </div>
                    <p className="text-xs font-mono text-[#526275] mt-1 mb-0">{review.targetUrl}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={handleCapture} disabled={capturing}>
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      {capturing ? "Capturing..." : "Capture 3 Viewports"}
                    </Button>
                    <label className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#cdd9e6] bg-white text-[#0c1118] hover:bg-[#f5f8fb] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      Upload Reference PNG
                      <input
                        type="file"
                        accept="image/png,image/jpeg"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleReferenceUpload(file);
                        }}
                      />
                    </label>
                    <Button size="sm" variant="outline" onClick={() => setFigmaOpen(true)}>
                      <Image className="w-3.5 h-3.5" aria-hidden="true" />
                      Figma Import
                    </Button>
                  </div>
                </div>

                {/* Responsive Device Frame Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e8f0] pt-3">
                  <div className="inline-flex rounded-xl bg-[#e2eaf2] p-1" role="group" aria-label="Viewport preset">
                    {(
                      [
                        ["desktop", "Desktop 1280×800", Monitor],
                        ["tablet", "Tablet 768×1024", Tablet],
                        ["mobile", "Mobile 393×852", Smartphone],
                      ] as const
                    ).map(([id, label, Icon]) => (
                      <Button
                        key={id}
                        size="sm"
                        variant={preset === id ? "primary" : "ghost"}
                        onClick={() => setPreset(id)}
                        aria-pressed={preset === id}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        {label}
                      </Button>
                    ))}
                  </div>
                  <span className="text-xs text-[#526275] flex items-center gap-1">
                    <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    Click anywhere on the captured preview to pin an annotation
                  </span>
                </div>

                {!activeSnapshot ? (
                  <EmptyState
                    title="No responsive captures yet"
                    description='Click "Capture 3 Viewports" to take real Playwright screenshots at Desktop, Tablet, and Mobile sizes.'
                  />
                ) : (
                  <div className="space-y-4">
                    <div
                      className="relative mx-auto rounded-2xl overflow-hidden border-2 border-[#0d1015]/15 bg-white cursor-crosshair"
                      style={{
                        maxWidth:
                          preset === "mobile" ? "393px" : preset === "tablet" ? "640px" : "100%",
                      }}
                      onClick={handleImageClick}
                    >
                      <img
                        src={artifactContentUrl(activeSnapshot.artifactId)}
                        alt={`${preset} preview of ${review.title}`}
                        className="w-full block select-none"
                      />
                      {review.referenceArtifactId && preset === "desktop" && (
                        <img
                          src={artifactContentUrl(review.referenceArtifactId)}
                          alt="Reference design overlay"
                          className="absolute inset-0 w-full h-full object-cover object-top pointer-events-none"
                          style={{ opacity: compareOpacity / 100 }}
                        />
                      )}
                      {visibleAnnotations.map((ann, idx) => (
                        <span
                          key={ann.id}
                          style={{ left: `${ann.xPercent}%`, top: `${ann.yPercent}%` }}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center border-2 border-white shadow ${
                            ann.resolved
                              ? "bg-[#0f7a4e] text-white"
                              : ann.severity === "issue"
                                ? "bg-[#b42318] text-white"
                                : "bg-[#0d1015] text-white"
                          }`}
                          title={ann.body}
                        >
                          {idx + 1}
                        </span>
                      ))}
                    </div>

                    {review.referenceArtifactId && preset === "desktop" && (
                      <div className="rounded-xl bg-[#edf2f7] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <label htmlFor="ref-opacity" className="font-semibold text-[#0c1118]">
                          Reference Overlay Opacity: {compareOpacity}%
                        </label>
                        <input
                          id="ref-opacity"
                          type="range"
                          min={0}
                          max={100}
                          value={compareOpacity}
                          onChange={(e) => setCompareOpacity(Number(e.target.value))}
                          className="w-48"
                        />
                        {typeof activeSnapshot.diffRatio === "number" && (
                          <Badge tone={activeSnapshot.diffRatio > 0.05 ? "warn" : "pass"}>
                            Pixel diff vs reference: {(activeSnapshot.diffRatio * 100).toFixed(2)}%
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </Card>

              {/* Annotations & Approval Bar */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Card className="space-y-3">
                  <h3 className="text-sm font-semibold text-[#0c1118] m-0">
                    Persisted Annotations ({visibleAnnotations.length})
                  </h3>
                  {visibleAnnotations.length === 0 ? (
                    <p className="text-xs text-[#526275] m-0">Click on the captured preview to drop a feedback pin.</p>
                  ) : (
                    <ol className="space-y-2 list-none p-0 m-0">
                      {visibleAnnotations.map((ann, idx) => (
                        <li key={ann.id} className="rounded-xl border border-[#d5e0eb] p-3 text-xs space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#0c1118]">
                              #{idx + 1} · {ann.author} ({ann.xPercent}%, {ann.yPercent}%)
                            </span>
                            <div className="flex items-center gap-1">
                              <Badge tone={ann.resolved ? "pass" : ann.severity === "issue" ? "fail" : "warn"}>
                                {ann.resolved ? "resolved" : ann.severity}
                              </Badge>
                            </div>
                          </div>
                          <p className="text-sm text-[#0c1118] m-0">{ann.body}</p>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                await api.updateAnnotation(ann.id, { resolved: !ann.resolved });
                                await loadReview(review.id);
                              }}
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              {ann.resolved ? "Reopen" : "Resolve"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label="Delete annotation"
                              onClick={async () => {
                                await api.deleteAnnotation(ann.id);
                                await loadReview(review.id);
                              }}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-[#b42318]" aria-hidden="true" />
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </Card>

                <Card className="space-y-3">
                  <h3 className="text-sm font-semibold text-[#0c1118] m-0">Review Approval</h3>
                  <Field label="Reviewer Note" htmlFor="rev-note">
                    <Textarea
                      id="rev-note"
                      rows={3}
                      value={approvalNote}
                      onChange={(e) => setApprovalNote(e.target.value)}
                      placeholder="Summarize layout verification or requested fixes"
                    />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => handleApproval("approved")}>
                      Approve Review
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => handleApproval("changes_requested")}>
                      Request Changes
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => handleApproval("pending")}>
                      Reset Pending
                    </Button>
                  </div>
                </Card>
              </div>
            </>
          )}
        </div>
      </div>

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Design Review">
        <form onSubmit={handleCreate} className="space-y-4">
          <Field label="Review Title" htmlFor="dr-title">
            <Input id="dr-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
          <Field label="Target URL" htmlFor="dr-url">
            <Input id="dr-url" type="url" value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Create Review</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(pendingPin)}
        onClose={() => setPendingPin(null)}
        title="Add Persisted Pin Annotation"
        description={pendingPin ? `Pinned at (${pendingPin.xPercent}%, ${pendingPin.yPercent}%)` : undefined}
      >
        <form onSubmit={handleSavePin} className="space-y-4">
          <Field label="Severity" htmlFor="pin-sev">
            <Select id="pin-sev" value={pinSeverity} onChange={(e) => setPinSeverity(e.target.value as "info" | "warning" | "issue")}>
              <option value="info">Info / Suggestion</option>
              <option value="warning">Warning / Alignment</option>
              <option value="issue">Blocking UI Issue</option>
            </Select>
          </Field>
          <Field label="Feedback Comment" htmlFor="pin-body">
            <Textarea id="pin-body" rows={3} value={pinBody} onChange={(e) => setPinBody(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPendingPin(null)}>Cancel</Button>
            <Button type="submit">Save Pin</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={figmaOpen}
        onClose={() => setFigmaOpen(false)}
        title="Import Frame from Figma REST API"
        description="Your Personal Access Token is sent only to the local Testmania server for this import and is never stored in browser localStorage."
      >
        <form onSubmit={handleFigmaImport} className="space-y-3.5">
          <Field label="Figma Personal Access Token" htmlFor="fg-tok">
            <Input id="fg-tok" type="password" value={figmaToken} onChange={(e) => setFigmaToken(e.target.value)} required />
          </Field>
          <Field label="Figma File Key" htmlFor="fg-file">
            <Input id="fg-file" value={figmaFileKey} onChange={(e) => setFigmaFileKey(e.target.value)} required placeholder="AbCdEf123456" />
          </Field>
          <Field label="Frame / Node ID" htmlFor="fg-node">
            <Input id="fg-node" value={figmaNodeId} onChange={(e) => setFigmaNodeId(e.target.value)} required placeholder="1:23" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFigmaOpen(false)}>Cancel</Button>
            <Button type="submit">Import Frame PNG</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
