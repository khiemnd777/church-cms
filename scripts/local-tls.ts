import { chmod, mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
// Private local CA: never install it into the host/global trust store.
export async function localTls(directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const ca = join(directory, "root-ca.pem"),
    caKey = join(directory, "root-ca-key.pem"),
    cert = join(directory, "localhost.pem"),
    key = join(directory, "localhost-key.pem"),
    csr = join(directory, "localhost.csr"),
    ext = join(directory, "localhost.ext");
  const openssl = (args: string[]) =>
    Bun.spawnSync(["openssl", ...args], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
  const reusableCa = openssl(["x509", "-in", ca, "-checkend", "60", "-noout"]);
  if (
    reusableCa &&
    (await Bun.file(key).exists()) &&
    openssl(["x509", "-in", cert, "-checkend", "60", "-noout"]) &&
    openssl(["verify", "-CAfile", ca, cert])
  )
    return { ca, cert, key };
  const run = (args: string[]) => {
    if (!openssl(args)) throw new Error("Local TLS generation failed");
  };
  if (!reusableCa || !(await Bun.file(caKey).exists()))
    run([
      "req",
      "-x509",
      "-newkey",
      "rsa:3072",
      "-nodes",
      "-keyout",
      caKey,
      "-out",
      ca,
      "-days",
      "365",
      "-subj",
      "/CN=Church CMS local CA",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-addext",
      "keyUsage=critical,keyCertSign,cRLSign",
    ]);
  run([
    "req",
    "-new",
    "-newkey",
    "rsa:3072",
    "-nodes",
    "-keyout",
    key,
    "-out",
    csr,
    "-subj",
    "/CN=localhost",
  ]);
  await Bun.write(
    ext,
    "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n",
  );
  run([
    "x509",
    "-req",
    "-in",
    csr,
    "-CA",
    ca,
    "-CAkey",
    caKey,
    "-CAcreateserial",
    "-out",
    cert,
    "-days",
    "30",
    "-sha256",
    "-extfile",
    ext,
  ]);
  await chmod(caKey, 0o600);
  await chmod(key, 0o600);
  await unlink(csr);
  await unlink(ext);
  return { ca, cert, key };
}
