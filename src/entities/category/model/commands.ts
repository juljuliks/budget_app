// The category's writes: each one tells the screens the data changed.
import { createCategory, updateCategory } from '@/db/categories';
import { createCategoryType, renameCategoryType, setCategoryTypePalette } from '@/db/categoryTypes';
import { setCategoryImpulse } from '@/db/impulse';
import { emitTransactionsChanged } from '@/domain/events';

export type CategoryFields = { name: string; emoji: string; typeId: number | null; color: string | null };

/**
 * Creates the category (no `id`) or saves it; its id. "Регулярные платежи" are not here: the plan's sheet turns them
 * on ("Регулярный платёж") and off.
 */
export async function saveCategory(id: number | undefined, v: CategoryFields): Promise<number> {
  const saved = id ?? (await createCategory(v.name, v.emoji, v.typeId, v.color));
  if (id !== undefined) await updateCategory(id, { name: v.name, emoji: v.emoji, typeId: v.typeId, color: v.color });
  emitTransactionsChanged();
  return saved;
}

/** Creates the section (no `id`) or renames it, with its palette (null — none of its own: by its place); its id. */
export async function saveCategoryType(id: number | undefined, name: string, palette: string | null): Promise<number> {
  const saved = id ?? (await createCategoryType(name));
  if (id !== undefined) await renameCategoryType(id, name);
  await setCategoryTypePalette(saved, palette);
  emitTransactionsChanged();
  return saved;
}

/** "Импульсивные покупки": its operations ask "Обдуманная" / "Импульсивная" (the answers given stay). */
export async function switchImpulse(id: number, on: boolean) {
  await setCategoryImpulse(id, on);
  emitTransactionsChanged();
}
