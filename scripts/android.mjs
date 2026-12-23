// Builds android/build/network-deck.apk from out/ and android/, with Google's build tools and nothing else.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Android/Sdk"), java = process.env.JAVA_HOME ?? join(homedir(), ".local/share/jdk-21");
const tool = (name) => join(sdk, "build-tools/36.0.0", name), platform = join(sdk, "platforms/android-36/android.jar"), build = resolve("android/build");
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, JAVA_HOME: java, PATH: `${java}/bin:${process.env.PATH}` } });
if (!existsSync("out/index.html")) throw new Error("out/ is missing: run pnpm build first");
if (!existsSync(platform) || !existsSync(join(java, "bin/javac"))) throw new Error("Install JDK 21 and the Android SDK (platforms;android-36, build-tools;36.0.0), or set JAVA_HOME and ANDROID_HOME");

/* The same key must sign every version, or the phone refuses the update. It is made once and kept outside the project. */
const home = join(homedir(), ".config/network-deck"), key = join(home, "android.keystore"), secret = join(home, "android.password");
if (!existsSync(key)) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  writeFileSync(secret, randomBytes(24).toString("hex"), { mode: 0o600 });
  run("keytool", ["-genkeypair", "-keystore", key, "-alias", "deck", "-keyalg", "RSA", "-keysize", "3072", "-validity", "18000", "-dname", "CN=Network Deck", "-storepass:file", secret, "-keypass:file", secret]);
  chmodSync(key, 0o600);
}

rmSync(build, { recursive: true, force: true });
mkdirSync(join(build, "classes"), { recursive: true });
cpSync("out", join(build, "assets/web"), { recursive: true, filter: (f) => !/\.txt$|sw\.js$|dashboard/.test(f) });
// Minutes since 2026, so each build counts as newer than the last.
const version = String(Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 60_000)), name = JSON.parse(readFileSync("package.json", "utf8")).version ?? "1.0";
run(tool("aapt2"), ["compile", "--dir", "android/res", "-o", join(build, "res.zip")]);
run(tool("aapt2"), ["link", "-o", join(build, "raw.apk"), "-I", platform, "--manifest", "android/AndroidManifest.xml", "--min-sdk-version", "29", "--target-sdk-version", "36", "--version-code", version, "--version-name", `${name}.${version}`, join(build, "res.zip")]);
run("javac", ["--release", "11", "-Xlint:-options", "-cp", platform, "-d", join(build, "classes"), "android/src/app/networkdeck/MainActivity.java"]);
run(tool("d8"), ["--release", "--min-api", "29", "--lib", platform, "--output", build, ...readdirSync(join(build, "classes/app/networkdeck")).map((f) => join(build, "classes/app/networkdeck", f))]);
run("jar", ["uf", "raw.apk", "classes.dex", "assets"], build);
run(tool("zipalign"), ["-f", "4", join(build, "raw.apk"), join(build, "aligned.apk")]);
run(tool("apksigner"), ["sign", "--ks", key, "--ks-pass", `file:${secret}`, "--out", join(build, "network-deck.apk"), join(build, "aligned.apk")]);
console.log(join(build, "network-deck.apk"));
