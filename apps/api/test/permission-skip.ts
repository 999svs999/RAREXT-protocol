import { getuid } from "node:process";

/**
 * Some fault-injection tests make a directory read-only with chmod(0o500) and
 * assert the write path reports an I/O failure. Root ignores directory
 * permissions, so under root those tests would assert a failure that cannot
 * happen — they must skip instead, with a reason, rather than pass vacuously or
 * fail for the privilege of the user running the suite.
 */
export const PERMISSION_SKIP =
  typeof getuid === "function" && getuid() === 0
    ? "running as root: a mode-0500 directory is still writable"
    : false;
