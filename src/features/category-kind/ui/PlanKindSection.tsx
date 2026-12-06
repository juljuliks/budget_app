import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { currentYm } from '@/db/plans';
import { PlanAmountModal } from '@/entities/plan';
import RadioGroup from '@/shared/ui/RadioGroup';
import SectionHeading from '@/shared/ui/SectionHeading';
import TextLink from '@/shared/ui/TextLink';
import { colors } from '@/shared/theme/theme';
import { useDisplayCurrency } from '@/shared/settings/displayCurrency';
import type { CategoryKind } from '../model/useCategoryKind';
import { CHANGE, choiceOf, KIND_HINTS, KIND_OPTIONS, KIND_TITLE, KindChoice } from '../texts';
import { font, radius, space } from '@/shared/theme/tokens';

/**
 * A category's page: «В плане» — its kind («Каждый месяц», «Копилка», «Не выбрано»), what a new month gets of it, what
 * a set one is («Траты с лимитом», «пн, чт», a fund's «Изменить»): every month's — the plan's sheet of this month (how it
 * repeats, its amount); a fund's sheet — the page passes it (`fundSetup`).
 */
export default function PlanKindSection({ k, fundSetup }: { k: CategoryKind; fundSetup: React.ReactNode }) {
  const shown = useDisplayCurrency();
  const d = k.data;
  if (!d) return null;
  const summary = k.picked === choiceOf(d.category.plan_kind) ? d.summary : null;
  return (
    <View>
      <SectionHeading title={KIND_TITLE} />
      <RadioGroup<KindChoice> options={KIND_OPTIONS} value={k.picked} onChange={k.pick} />
      {summary ? (
        <View style={styles.summary}>
          <Text style={styles.summaryText}>{summary}</Text>
          <TextLink label={CHANGE} onPress={k.edit} />
        </View>
      ) : null}
      <Text style={styles.hint}>{KIND_HINTS[k.picked]}</Text>
      {/* the kind saved: this month's amount of it at once */}
      <PlanAmountModal
        ym={currentYm()}
        currency={shown}
        target={k.amount}
        onClose={k.closeAmount}
        onSaved={k.amountDone}
        onBack={k.amountDone}
      />
      {fundSetup}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[10],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: space[12],
    paddingVertical: space[10],
    marginTop: space[4],
  },
  summaryText: { fontSize: font.body, color: colors.text, flexShrink: 1 },
  hint: { color: colors.muted, marginTop: space[6], fontSize: font.meta, lineHeight: 18 },
});
