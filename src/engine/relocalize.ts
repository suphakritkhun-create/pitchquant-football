/**
 * Re-generates the human-readable TEXT of a saved analysis (explanations, warnings, summaries) in the current
 * display language, without touching any number, odds, probability or recommendation.
 * Old records saved before Thai localisation contain English sentences; this lets them display in Thai.
 * If re-running fails for any reason the record is returned unchanged.
 */
import { analyse, type Analysis } from './model';
import type { PredictionRecord } from './settlement';

const THAI = /[\u0E00-\u0E7F]/;

export function needsRefresh(a: Analysis | null): boolean {
  if (!a || a.version === 2) return false;
  const sample = a.final?.text || a.ah?.explanation?.[0]?.factor || a.ou?.explanation?.[0]?.factor || '';
  return !!sample && !THAI.test(sample);
}

export function refreshText(rec: PredictionRecord): PredictionRecord {
  const old = rec.analysis;
  if (!old || !needsRefresh(old)) return rec;
  try {
    const fresh = analyse(rec.input, old.config, new Date(old.generatedAt));
    // Safety net: only adopt the new text when the numeric result is identical.
    const same = (x: number | undefined | null, y: number | undefined | null) => (x ?? null) === (y ?? null) || Math.abs((x ?? 0) - (y ?? 0)) < 1e-9;
    if (!same(fresh.ah?.ev, old.ah?.ev) || !same(fresh.ou?.ev, old.ou?.ev) || fresh.final.tier !== old.final.tier) return rec;
    const next: Analysis = {
      ...old,
      ahMove: { ...old.ahMove, summary: fresh.ahMove.summary },
      ouMove: { ...old.ouMove, summary: fresh.ouMove.summary },
      x2Move: { ...old.x2Move, summary: fresh.x2Move.summary },
      quality: { ...old.quality, missing: fresh.quality.missing, warnings: fresh.quality.warnings, components: old.quality.components.map((c, i) => ({ ...c, label: fresh.quality.components[i]?.label ?? c.label })) },
      lambda: { ...old.lambda, components: old.lambda.components.map((c, i) => ({ ...c, name: fresh.lambda.components[i]?.name ?? c.name })) },
      ah: old.ah && fresh.ah ? { ...old.ah, explanation: fresh.ah.explanation } : old.ah,
      ou: old.ou && fresh.ou ? { ...old.ou, explanation: fresh.ou.explanation } : old.ou,
      final: { ...old.final, text: fresh.final.text, warnings: fresh.final.warnings, reliabilityLabel: fresh.final.reliabilityLabel },
    };
    return { ...rec, analysis: next };
  } catch {
    return rec;
  }
}
