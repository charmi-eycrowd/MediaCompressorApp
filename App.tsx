import React, { useState } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  TouchableOpacity,
  Image,
  Platform,
  StyleSheet,
  ScrollView,
  Alert,
} from 'react-native';

import { launchImageLibrary, ImageLibraryOptions, Asset } from 'react-native-image-picker';
import DocumentPicker, { DocumentPickerResponse } from 'react-native-document-picker';
import RNFS from 'react-native-fs';
import {
  Image as RNImageCompressor,
  Video as RNVideoCompressor,
} from 'react-native-compressor';

const bytesToPretty = (b?: number | null) => {
  if (!b && b !== 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let x = b!;
  while (x >= 1024 && i < units.length - 1) {
    x /= 1024;
    i++;
  }
  return `${x.toFixed(2)} ${units[i]}`;
};

export default function App() {
  const [srcUri, setSrcUri] = useState<string | null>(null);
  const [srcType, setSrcType] = useState<'image' | 'video' | null>(null);
  const [srcSize, setSrcSize] = useState<number | null>(null);

  const [cmpUri, setCmpUri] = useState<string | null>(null);
  const [cmpSize, setCmpSize] = useState<number | null>(null);

  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [uploadOk, setUploadOk] = useState<boolean | null>(null);

  const reset = () => {
    setCmpUri(null);
    setCmpSize(null);
    setProgress(0);
    setUploadOk(null);
  };

  const statSize = async (uri: string): Promise<number | null> => {
    try {
      let path = uri;
      if (uri.startsWith('content://')) {
        const dest = `${RNFS.CachesDirectoryPath}/picked_${Date.now()}`;
        await RNFS.copyFile(uri, dest);
        path = `file://${dest}`;
      }
      const p = path.replace('file://', '');
      const info = await RNFS.stat(p);
      return info.size;
    } catch (e) {
      console.log('stat error', e);
      return null;
    }
  };

  // ---- Pick from gallery ----
  const pickFromGallery = async (mediaType: 'photo' | 'video') => {
    reset();

    const options: ImageLibraryOptions = {
      mediaType,
      selectionLimit: 1,
    };

    const result = await launchImageLibrary(options);

    if (result.didCancel) return;
    if (result.errorCode) {
      Alert.alert('Picker error', result.errorMessage || result.errorCode);
      return;
    }

    const asset: Asset | undefined = result.assets?.[0];
    if (!asset?.uri) return;

    const type = mediaType === 'video' || asset.type?.startsWith('video') ? 'video' : 'image';
    setSrcUri(asset.uri);
    setSrcType(type);

    const size = await statSize(asset.uri);
    setSrcSize(size);
  };

  // ---- Pick from Files / iCloud ----
  const pickFromFiles = async () => {
    reset();
    try {
      const res: DocumentPickerResponse = await DocumentPicker.pickSingle({
        type: [DocumentPicker.types.allFiles],
        copyTo: 'cachesDirectory',
      });

      const uri = res.fileCopyUri || res.uri;
      const isVideo =
        res.type?.startsWith('video') ||
        /\.(mp4|mov|m4v|webm|avi)$/i.test(res.name || '');
      // default to image if uncertain
      setSrcUri(uri);
      setSrcType(isVideo ? 'video' : 'image');

      const size = await statSize(uri);
      setSrcSize(size);
    } catch (e) {
      if (!DocumentPicker.isCancel(e)) {
        Alert.alert('Picker error', String(e));
      }
    }
  };

  // ---- Compression ----
  const compress = async () => {
    if (!srcUri || !srcType) return;

    try {
      setProgress(0);
      let outUri: string | null = null;

      if (srcType === 'image') {
        // Cast because the lib's TS defs don't include the 3rd progress callback param
        outUri = await (RNImageCompressor.compress as any)(
          srcUri,
          {
            compressionMethod: 'auto',
            quality: 0.8,
            maxWidth: 1920,
            maxHeight: 1920,
          },
          (p: number) => setProgress(p)
        );
      } else {
        outUri = await (RNVideoCompressor.compress as any)(
          srcUri,
          {
            compressionMethod: 'auto',
            maxSize: 1280, // approx longest side
          },
          (p: number) => setProgress(p)
        );
      }

      if (outUri) {
        setCmpUri(outUri);
        const size = await statSize(outUri);
        setCmpSize(size);
      }
    } catch (e) {
      Alert.alert('Compression error', String(e));
    }
  };

  // ---- Upload ----
  const upload = async () => {
    if (!cmpUri || !srcType) return;

    const name = srcType === 'image' ? 'image.jpg' : 'video.mp4';
    const mime = srcType === 'image' ? 'image/jpeg' : 'video/mp4';

    const form = new FormData();
    form.append('file', {
      uri: cmpUri,
      name,
      type: mime,
    } as any);

    try {
      setUploading(true);
      setUploadOk(null);

      const res = await fetch('https://httpbin.org/post', {
        method: 'POST',
        body: form,
        headers: { Accept: 'application/json' },
      });

      setUploadOk(res.ok);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      Alert.alert('Upload', 'Upload successful 🎉');
    } catch (e) {
      setUploadOk(false);
      Alert.alert('Upload failed', String(e));
    } finally {
      setUploading(false);
    }
  };

  const savings = srcSize && cmpSize ? ((1 - cmpSize / srcSize) * 100).toFixed(1) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#0b0c10' }}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>Media Compressor & Uploader</Text>

        <View style={styles.row}>
          <Btn label="Pick Photo (Gallery)" onPress={() => pickFromGallery('photo')} />
          <Btn label="Pick Video (Gallery)" onPress={() => pickFromGallery('video')} />
        </View>

        <Btn label="Pick from Files (iCloud/Drive/Local)" onPress={pickFromFiles} />

        <View style={styles.card}>
          <Text style={styles.h2}>Original</Text>
          <Text style={styles.kv}>Type: {srcType || '-'}</Text>
          <Text style={styles.kv}>Size: {bytesToPretty(srcSize)}</Text>
          {srcType === 'image' && srcUri && (
            <Image source={{ uri: srcUri }} style={styles.preview} resizeMode="contain" />
          )}
        </View>

        <Btn label="Compress" onPress={compress} disabled={!srcUri} />

        {!!progress && progress < 1 && (
          <Text style={styles.progress}>Compressing… {(progress * 100).toFixed(0)}%</Text>
        )}

        <View style={styles.card}>
          <Text style={styles.h2}>Compressed</Text>
          <Text style={styles.kv}>Size: {bytesToPretty(cmpSize)}</Text>
          {savings && <Text style={styles.savings}>Saved ~{savings}%</Text>}
          {srcType === 'image' && cmpUri && (
            <Image source={{ uri: cmpUri }} style={styles.preview} resizeMode="contain" />
          )}
        </View>

        <Btn
          label={uploading ? 'Uploading…' : 'Upload'}
          onPress={upload}
          disabled={!cmpUri || uploading}
        />

        {uploadOk === true && <Text style={styles.ok}>Upload OK ✅</Text>}
        {uploadOk === false && <Text style={styles.err}>Upload failed ❌</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

function Btn({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[styles.btn, disabled && { opacity: 0.6 }]}>
      <Text style={styles.btnText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  title: { color: '#66fcf1', fontSize: 22, fontWeight: '700', textAlign: 'center', marginBottom: 6 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  btn: { backgroundColor: '#45a29e', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, marginVertical: 4 },
  btnText: { color: '#0b0c10', fontWeight: '700' },
  card: { backgroundColor: '#1f2833', borderRadius: 12, padding: 12, marginVertical: 6 },
  h2: { color: '#c5c6c7', fontWeight: '700', marginBottom: 4 },
  kv: { color: '#c5c6c7', marginBottom: 2 },
  preview: { width: '100%', height: 200, backgroundColor: '#000', borderRadius: 8, marginTop: 8 },
  progress: { color: '#c5c6c7', textAlign: 'center' },
  savings: { color: '#66fcf1', marginTop: 2, fontWeight: '700' },
  ok: { color: '#66fcf1', textAlign: 'center', marginTop: 6 },
  err: { color: '#ff6b6b', textAlign: 'center', marginTop: 6 },
});
