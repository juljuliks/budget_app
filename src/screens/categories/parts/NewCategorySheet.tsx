import React, { useEffect, useState } from 'react';
import { CategorySheet } from '@/entities/category';
import { KIND_OPTIONS, KIND_TITLE, KindChoice, kindOf, setNewCategoryKind } from '@/features/category-kind';
import RadioGroup from '@/shared/ui/RadioGroup';
import SectionHeading from '@/shared/ui/SectionHeading';
import { SAVE_FAILED } from '@/shared/lib/strings';
import { toastFailure } from '@/shared/ui/toast';

type Props = {
  visible: boolean;
  typeId?: number;
  onClose: () => void;
  onSaved?: (id: number, created: boolean) => void;
};

/** CategorySheet + plan kind picker: the kind is saved after the category is created («Не выбрано» — nothing saved). */
export default function NewCategorySheet({ visible, typeId, onClose, onSaved }: Props) {
  const [planKind, setPlanKind] = useState<KindChoice>('none');

  useEffect(() => {
    if (visible) setPlanKind('none');
  }, [visible]);

  const handleSaved = (id: number, created: boolean) => {
    const kind = created && planKind !== 'none' ? setNewCategoryKind(id, kindOf(planKind)) : Promise.resolve();
    kind.then(() => onSaved?.(id, created)).catch(toastFailure('new category kind', SAVE_FAILED));
  };

  const extra = (
    <>
      <SectionHeading title={KIND_TITLE} />
      <RadioGroup<KindChoice> options={KIND_OPTIONS} value={planKind} onChange={setPlanKind} />
    </>
  );

  return <CategorySheet visible={visible} typeId={typeId} onClose={onClose} onSaved={handleSaved} extra={extra} />;
}
