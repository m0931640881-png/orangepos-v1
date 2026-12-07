import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

// This client-side recovery path is a convenience control, not a server-side security boundary.
const ENGINEER_CODE_FINGERPRINT = "aae2fc830f72221482d79645d710e05eb587396f6d5808725187b205efa681c3";
const ENGINEER_CODE_DOMAIN = "OrangePOS-engineer-recovery-v1:";

export function isEngineerMasterCode(value: string): boolean {
  if (!/^\d{8}$/.test(value)) return false;
  const actual = bytesToHex(sha256(utf8ToBytes(`${ENGINEER_CODE_DOMAIN}${value}`)));
  let difference = 0;
  for (let index = 0; index < ENGINEER_CODE_FINGERPRINT.length; index += 1) {
    difference |= actual.charCodeAt(index) ^ ENGINEER_CODE_FINGERPRINT.charCodeAt(index);
  }
  return difference === 0;
}
