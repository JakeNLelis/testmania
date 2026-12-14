import { CheckCircle2, Layers } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { type VisualBaseline, type VisualComparison, api, artifactContentUrl } from "../lib/api.js";
import { Badge, Button, Card, EmptyState, Field, Input, ModalDialog, statusTone } from "./ui/primitives.js";

export function VisualBaselinesView({
  projectId,
  onRefreshGlobal,
}: {
  projectId: string | null;
  onRefreshGlobal: () => void;
}) {
  const [baselines, setBaselines] = useState<VisualBaseline[]>([]);
  const [comparisons, setComparisons] = useState<VisualComparison[]>([]);
  const [approving, setApproving] = useState<VisualComparison | null>(null);
  const [approvalNote, setApprovalNote] = useState("");

  const load = async () => {
    if (!projectId) return;
    try {
      const res = await api.listVisualBaselines(projectId);
      setBaselines(res.baselines);
      setComparisons(res.comparisons);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load visual baselines");
    }
  };

  useEffect(() => {
    void load();
  }, [projectId]);

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approving) return;
    try {
      await api.approveVisualComparison(approving.id, approvalNote.trim() || undefined);
      toast.success(`Baseline "${approving.baselineKey}" approved`);
      setApproving(null);
      setApprovalNote("");
      await load();
      onRefreshGlobal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to approve baseline");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0c1118] m-0">
          Visual Baselines & Regression Diffs
        </h1>
        <p className="text-sm text-[#526275] mt-1 mb-0">
          Deterministic pixel-level regression checks against explicitly approved baselines — separate from run evidence and advisory AI analysis.
        </p>
      </div>

      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#0c1118] m-0 flex items-center gap-2">
            <Layers className="w-4 h-4" aria-hidden="true" />
            Recent Visual Comparisons ({comparisons.length})
          </h2>
        </div>

        {comparisons.length === 0 ? (
          <EmptyState
            title="No visual comparisons yet"
            description='Run a scenario containing a "visualCompare" step (such as the seeded Pulseboard Dashboard journey) to capture and review baseline diffs.'
          />
        ) : (
          <div className="space-y-4">
            {comparisons.map((comp) => (
              <div key={comp.id} className="rounded-2xl border border-[#d5e0eb] bg-[#f7fafd] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-[#0c1118] m-0">{comp.baselineKey}</h3>
                      <Badge tone={statusTone(comp.status)}>{comp.status}</Badge>
                    </div>
                    <p className="text-xs text-[#526275] mt-1 mb-0 tabular-nums">
                      Viewport {comp.viewport.width}×{comp.viewport.height} · Diff {(comp.diffRatio * 100).toFixed(2)}% (
                      {comp.diffPixels.toLocaleString()} / {comp.totalPixels.toLocaleString()} px) · Threshold ≤{" "}
                      {(comp.threshold * 100).toFixed(2)}%
                    </p>
                  </div>
                  {(comp.status === "no_baseline" || comp.status === "diff_detected") && (
                    <Button size="sm" onClick={() => setApproving(comp)}>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Approve as New Baseline
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[#526275]">Baseline</div>
                    {comp.baselineArtifactId ? (
                      <img
                        src={artifactContentUrl(comp.baselineArtifactId)}
                        alt={`Baseline for ${comp.baselineKey}`}
                        className="w-full rounded-xl border border-[#cdd9e6] bg-white"
                      />
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#c5d3e2] p-6 text-xs text-[#526275] text-center">
                        No approved baseline yet
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[#526275]">Actual Capture</div>
                    <img
                      src={artifactContentUrl(comp.actualArtifactId)}
                      alt={`Actual capture for ${comp.baselineKey}`}
                      className="w-full rounded-xl border border-[#cdd9e6] bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[#b42318]">Pixelmatch Diff</div>
                    {comp.diffArtifactId ? (
                      <img
                        src={artifactContentUrl(comp.diffArtifactId)}
                        alt={`Pixel diff for ${comp.baselineKey}`}
                        className="w-full rounded-xl border border-[#fecdca] bg-white"
                      />
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#c5d3e2] p-6 text-xs text-[#526275] text-center">
                        Approve an initial baseline to generate diffs on future runs
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-base font-semibold text-[#0c1118] m-0">
          Approved Baselines ({baselines.length})
        </h2>
        {baselines.length === 0 ? (
          <p className="text-sm text-[#526275] m-0">No approved baselines stored for this project yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {baselines.map((b) => (
              <div key={b.id} className="rounded-2xl border border-[#d5e0eb] bg-white p-3 space-y-2">
                <img
                  src={artifactContentUrl(b.artifactId)}
                  alt={`Approved baseline ${b.baselineKey}`}
                  className="w-full aspect-[16/10] object-cover object-top rounded-xl border border-[#e2e8f0]"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-[#0c1118]">{b.baselineKey}</span>
                  <span className="text-xs font-mono text-[#526275]">
                    {b.viewport.width}×{b.viewport.height}
                  </span>
                </div>
                <p className="text-xs text-[#526275] m-0">
                  Approved by {b.approvedBy} · {new Date(b.approvedAt).toLocaleString()}
                </p>
                {b.approvalNote && <p className="text-xs text-[#334155] m-0 italic">“{b.approvalNote}”</p>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <ModalDialog
        open={Boolean(approving)}
        onClose={() => setApproving(null)}
        title={`Approve Baseline — ${approving?.baselineKey ?? ""}`}
        description="Explicitly promotes the captured screenshot as the new approved visual regression baseline."
      >
        <form onSubmit={handleApprove} className="space-y-4">
          <Field label="Approval Note (optional)" htmlFor="bsl-note">
            <Input
              id="bsl-note"
              value={approvalNote}
              onChange={(e) => setApprovalNote(e.target.value)}
              placeholder="Verified header layout update"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setApproving(null)}>Cancel</Button>
            <Button type="submit">Confirm & Approve Baseline</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
