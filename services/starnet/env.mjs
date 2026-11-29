// Agent modules read keys and storage paths at import time. Load the checkout's
// `.env` first, so a container that mounts it gets the same configuration the
// globe has, without copying secrets into the image.
try {
  process.loadEnvFile?.('.env');
} catch {
  // No `.env` is a valid configuration: keys may come from the environment.
}
