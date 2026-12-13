import React from 'react';
import { StyleSheet, View } from 'react-native';
import { openBackup, openLockOptions } from '@/shared/navigation/sheets';
import { LockSettings } from '@/features/app-lock';
import { AppVersion } from '@/features/app-update';
import Row from './Row';

/** «Приложение»: the lock, the backup, the installed version (and «Обновить до …» when a newer one is out). */
export default function AppTab({ open }: { open: boolean }) {
  return (
    <View style={styles.container}>
      <LockSettings open={open} onOptions={openLockOptions} />
      <View style={styles.bottom}>
        <Row label="Резервная копия" onPress={openBackup} />
        <AppVersion open={open} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'space-between' },
  bottom: {},
});
