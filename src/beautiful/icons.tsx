import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Loader2,
  Paperclip,
  Search,
  Trash2,
  Upload,
  X,
  type LucideProps,
} from "lucide-react";

export type IconProps = LucideProps & { size?: number };

export const IconAttachment = ({ size = 16, ...p }: IconProps) => <Paperclip size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconCalendar = ({ size = 16, ...p }: IconProps) => <Calendar size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconCheck = ({ size = 16, ...p }: IconProps) => <Check size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconChevronDown = ({ size = 16, ...p }: IconProps) => <ChevronDown size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconChevronLeft = ({ size = 16, ...p }: IconProps) => <ChevronLeft size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconChevronRight = ({ size = 16, ...p }: IconProps) => <ChevronRight size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconClose = ({ size = 16, ...p }: IconProps) => <X size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconCopy = ({ size = 16, ...p }: IconProps) => <Copy size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconExternalLink = ({ size = 16, ...p }: IconProps) => <ExternalLink size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconLoader = ({ size = 16, className = "", ...p }: IconProps) => (
  <Loader2 size={size} strokeWidth={1.75} aria-hidden="true" className={`bui-icon-spin ${className}`.trim()} {...p} />
);
export const IconSearch = ({ size = 16, ...p }: IconProps) => <Search size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconTrash = ({ size = 16, ...p }: IconProps) => <Trash2 size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
export const IconUpload = ({ size = 16, ...p }: IconProps) => <Upload size={size} strokeWidth={1.75} aria-hidden="true" {...p} />;
