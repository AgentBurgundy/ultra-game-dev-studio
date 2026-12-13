import type { Recipe } from './promptdata';

/// Fills a recipe template from its slot values. An empty slot is left as a
/// visible marker so the prompt never ships with a silent hole in it.
export function assemble(recipe: Recipe, values: Record<string, string>): string {
  return recipe.template.replace(/\{\{(\w+)\}\}/g, (_m, id: string) => {
    const slot = recipe.slots.find((s) => s.id === id);
    const v = (values[id] ?? '').trim();
    return v ? v : '\u2039' + (slot ? slot.label.toLowerCase() : id) + '\u203a';
  });
}
