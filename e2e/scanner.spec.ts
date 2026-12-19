import { test, expect } from "@playwright/test";
import QRCode from "qrcode";
import { existsSync, readdirSync } from "node:fs";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("全角の番号を正規化し、所持枚数を保存・検索・削除できる", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("手入力").click();
  await page.getByRole("textbox").fill("ｅ１－１２ｒ");
  await button("増やす").click();
  await button("2枚追加する").click();
  await expect(page.getByText("E1-12 R", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("2 枚", { exact: true })).toBeVisible();
  await page.getByRole("searchbox").fill("66");
  await expect(page.getByText("該当するカードがありません")).toBeVisible();
  await page.getByRole("searchbox").clear();
  await button("E1-12 R を増やす").click();
  await expect(page.getByText("3 枚", { exact: true })).toBeVisible();
  for (let i = 0; i < 3; i++) await button("E1-12 R を減らす").click();
  await button("削除する").click();
  await expect(page.getByText("まだカードがありません")).toBeVisible();
});

test("別のQRは登録しない", async ({ page }) => {
  await page.getByLabel("写真を選択").setInputFiles({
    name: "qr.png",
    mimeType: "image/png",
    buffer: await QRCode.toBuffer("https://example.com/"),
  });
  await expect(page.getByRole("alert")).toContainText("QRコードを検出できませんでした");
});

test("カメラに映ったQRから確認画面に進み、登録まで枚数は変わらない", async ({ page }) => {
  const url = await QRCode.toDataURL("HTTPS://DCD.AIKATSU.COM/ENCORE/ABCDEFGHIJKLMNOP", {
    width: 200,
  });
  await page.evaluate(async (url) => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 640, 480);
    const img = new Image();
    img.src = url;
    await img.decode();
    ctx.drawImage(img, 180, 100);
    ctx.fillStyle = "black";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("E1-12 R", 173, 323);
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(10);
      const timer = setInterval(() => {
        if (!stream.active) clearInterval(timer);
        else ctx.drawImage(img, 180, 100);
      }, 100);
      return stream;
    };
  }, url);
  await page.getByRole("button", { name: "カメラを起動" }).click();
  await expect(page.getByRole("heading", { name: "読み取り結果を確認" })).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByText("まだカードがありません")).toBeVisible();
});

test("リンクと画像を取得できる", async ({ page, request }) => {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const urls = await page
    .locator("a[href],img,link[rel=icon]")
    .evaluateAll((nodes) => nodes.map((el) => el.getAttribute("href") || el.getAttribute("src")));
  for (const url of urls) expect((await request.get(url!)).ok()).toBeTruthy();
});

for (const file of readdirSync(".").filter((f) => /^ChatGPT .*23_58_(21|55)\.jpg$/.test(f))) {
  test("実写真の全カードを順次確認して登録できる " + file.slice(-6), async ({ page }) => {
    await page.getByLabel("写真を選択").setInputFiles(file);
    const count = file.endsWith("21.jpg") ? 2 : 4;
    const results = [];
    for (let i = 0; i < count; i++) {
      const input = page.getByRole("textbox");
      await expect(input).toBeVisible({ timeout: 15000 });
      results.push(await input.inputValue());
      await page.getByRole("button", { name: "1枚追加する" }).click();
      if (i < count - 1)
        await expect(page.getByText("このあと " + (count - i - 1) + " 枚")).toHaveCount(0);
    }
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(results.sort()).toEqual([
      ...Array(count / 2).fill("E1-12 R"),
      ...Array(count / 2).fill("E1-66 N"),
    ]);
    await page.reload();
    await expect(page.getByText(count / 2 + " 枚", { exact: true })).toHaveCount(2);
  });
}

test("カメラの失敗後にリトライすると再起動できる", async ({ page }) => {
  await page.evaluate(() => {
    let calls = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      if (++calls === 1) throw new Error("camera busy");
      return document.createElement("canvas").captureStream();
    };
  });
  await page.getByRole("button", { name: "カメラを起動" }).click();
  await expect(page.getByRole("alert")).toContainText("カメラを開けませんでした");
  await page.getByRole("button", { name: "リトライ" }).click();
  await expect(page.getByRole("heading", { name: "スキャン中" })).toBeVisible();
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.srcObject instanceof MediaStream),
    )
    .toBe(true);
});

test("写真の失敗後にリトライすると別の写真を選べる", async ({ page }) => {
  await page
    .getByLabel("写真を選択")
    .setInputFiles({ name: "bad.jpg", mimeType: "image/jpeg", buffer: Buffer.from("invalid") });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "リトライ" }).click();
  await (
    await chooser
  ).setFiles({
    name: "qr.png",
    mimeType: "image/png",
    buffer: await QRCode.toBuffer("https://example.com/"),
  });
  await expect(page.getByRole("alert")).toContainText("QRコードを検出できませんでした");
});
if (existsSync("tmp/EP-022 N.jpg")) {
  test("横向きのアクセサリーから右下の番号とレアリティを読む", async ({ page }) => {
    await page.getByLabel("写真を選択").setInputFiles("tmp/EP-022 N.jpg");
    await expect(page.getByRole("textbox")).toHaveValue("EP-022 N", { timeout: 15000 });
  });
}
if (existsSync("tmp/E1-59 R.jpg")) {
  test("低解像度のアクセサリーでも確認した番号を次回から再利用できる", async ({ page }) => {
    const upload = () => page.getByLabel("写真を選択").setInputFiles("tmp/E1-59 R.jpg");
    await upload();
    const number = page.getByRole("textbox");
    await expect(number).toHaveValue(/^(E1-59 R)?$/, { timeout: 15000 });
    if (!(await number.inputValue())) {
      await expect(page.getByRole("button", { name: "リトライ" })).toBeVisible();
      await number.fill("E1-59 R");
    }
    await page.getByRole("button", { name: "1枚追加する" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.reload();
    await upload();
    await expect(number).toHaveValue("E1-59 R");
  });
}
