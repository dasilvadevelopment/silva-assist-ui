import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Full-screen EAN/UPC scanner; calls onScanned once. */
export function BarcodeScanner({ onScanned, onClose }: { onScanned: (code: string) => void; onClose: () => void }) {
  const theme = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [permission, requestPermission]);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={styles.scanner}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
            onBarcodeScanned={(result) => {
              if (!done.current && result.data) {
                done.current = true;
                onScanned(result.data);
              }
            }}
          />
        ) : (
          <View style={styles.scannerMessage}>
            <ThemedText type="default" style={styles.scannerText}>
              {permission && !permission.canAskAgain
                ? 'Camera access is off for Silva. Turn it on in Android settings.'
                : 'Waiting for camera permission…'}
            </ThemedText>
          </View>
        )}
        <SafeAreaView style={styles.scannerOverlay} pointerEvents="box-none">
          <Pressable onPress={onClose} style={[styles.scannerClose, { backgroundColor: theme.background }]}>
            <Icon name="close" size={22} color={theme.text} />
          </Pressable>
          <View style={styles.scanFrame} pointerEvents="none" />
          <ThemedText type="smallBold" style={styles.scannerText}>
            Point at the barcode
          </ThemedText>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scanner: { flex: 1, backgroundColor: '#000000' },
  scannerMessage: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  scannerOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'space-between', padding: Spacing.four },
  scannerClose: { alignSelf: 'flex-start', borderRadius: Radius.pill, padding: Spacing.two },
  scanFrame: { width: '80%', height: 160, borderWidth: 2, borderColor: '#ffffff', borderRadius: Radius.medium },
  scannerText: { color: '#ffffff', textAlign: 'center', marginBottom: Spacing.four },
});
