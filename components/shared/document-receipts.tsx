import { ukDateTime } from "@/lib/admin/format";
import type { DocumentReceipt } from "@/lib/cleaner/document-receipts";

export function DocumentReceiptList({ files }: { files?: DocumentReceipt[] }) {
  if (!files?.length) return null;
  return (
    <ul className="my-2 space-y-1 text-sm text-[#5c5670]">
      {files.map(({ name, uploadedAt }, index) => (
        <li className="[overflow-wrap:anywhere]" key={index}>
          <span className="font-medium">{name}</span>
          <span className="block text-xs">
            Uploaded {ukDateTime(uploadedAt)} UK time
          </span>
        </li>
      ))}
    </ul>
  );
}
