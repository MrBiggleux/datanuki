import {
  Binary,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  Mail,
  Presentation,
  type LucideIcon,
} from 'lucide-react';
import type { BlobFamily } from '../lib/blob';

const ICONS: Record<BlobFamily, LucideIcon> = {
  image: FileImage,
  pdf: FileText,
  document: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  email: Mail,
  archive: FileArchive,
  audio: FileAudio,
  video: FileVideo,
  text: FileType,
  binary: Binary,
};

/** Icône d'une valeur binaire selon sa famille (image, document, classeur…). */
export function BlobIcon({ family, size = 12 }: { family: BlobFamily; size?: number }) {
  const Icon = ICONS[family];
  return <Icon size={size} className={`blob-icon blob-family-${family}`} />;
}
