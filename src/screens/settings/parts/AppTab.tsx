import React from 'react';
import { StyleSheet, View } from 'react-native';
import { openBackup, openLockOptions } from '@/shared/navigation/sheets';
import { LockSettings } from '@/features/app-lock';
import { AppVersion } from '@/features/app-update';
import Row from './Row';

/**
 * «Приложение»: the lock, the backup; the installed version (and «Обновить до …» when a newer one is out) — at the
 * bottom of the page.
 */
export default function AppTab({ open }: { open: boolean }) {
  return (
    <View style={styles.tab}>
      <LockSettings open={open} onOptions={openLockOptions} />
      <Row label="Резервная копия" onPress={openBackup} />
      <View style={styles.bottom}>
        <AppVersion open={open} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tab: { flex: 1 },
  bottom: { marginTop: 'auto' },
});
