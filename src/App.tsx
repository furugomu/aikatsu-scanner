import { useEffect, useRef, useState } from "react";
import {
  Camera,
  ImagePlus,
  Keyboard,
  CircleHelp,
  Layers,
  X,
  Plus,
  Minus,
  LoaderCircle,
  ScanLine,
  RotateCcw,
  Search,
  BookHeart,
  Check,
} from "lucide-react";
import { cardNumber, change, list, type Card } from "./cards";
import type { detect } from "./scan";
import "./App.css";

type Screen = "home" | "help" | "camera" | "busy" | "edit" | "remove" | "failure";
type Scan = Awaited<ReturnType<typeof detect>>[number];
function CameraView({
  onScan,
  onError,
}: {
  onScan: (scan: Scan) => void;
  onError: (message: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let done = false,
      stream: MediaStream | undefined,
      timer: number;
    async function start() {
      const el = video.current!;
      if (!navigator.mediaDevices?.getUserMedia)
        return onError("カメラにはHTTPS接続が必要です。写真からも登録できます。");
      const scanner = await import("./scan");
      if (done) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      if (done) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      el.srcObject = stream;
      await el.play();
      async function check() {
        if (done) return;
        const [result] = await scanner.detect(el);
        if (done) return;
        if (result) onScan(result);
        else
          timer = window.setTimeout(
            () =>
              check().catch(() => {
                if (!done) onError("読み取りに失敗しました");
              }),
            350,
          );
      }
      await check();
    }
    void start().catch(() => {
      if (!done)
        onError("カメラを開けませんでした。カメラの使用を許可するか、写真を選んでください。");
    });
    return () => {
      done = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onScan, onError]);
  return (
    <>
      <video muted playsInline ref={video} />
      <p>裏面のQRコードとその下の番号を映してください</p>
    </>
  );
}

function App() {
  const [cards, setCards] = useState<Card[]>([]);
  const [screen, show] = useState<Screen>("home");
  const [input, setInput] = useState("");
  const [amount, setAmount] = useState(1);
  const [fromPhoto, setFromPhoto] = useState(false);
  const [scan, setScan] = useState<Scan>();
  const [message, setMessage] = useState("");
  const [query, search] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<Scan[]>([]);
  const job = useRef(0);
  const number = cardNumber(input);
  const found = cards.find((c) => c.number === number);
  const filtered = cards.filter((c) =>
    c.number
      .replaceAll(" ", "")
      .includes(query.normalize("NFKC").toUpperCase().replaceAll(" ", "")),
  );
  useEffect(() => {
    void list()
      .then(setCards)
      .catch(() => setStorageError(true));
  }, []);
  useEffect(() => {
    if (screen === "home") dialog.current?.close();
    else dialog.current?.showModal();
  }, [screen]);
  function close() {
    setQueue([]);
    job.current++;
    show("home");
  }
  function startCamera() {
    setFromPhoto(false);
    show("camera");
  }
  function retry() {
    if (fromPhoto) file.current?.click();
    else startCamera();
  }
  function fail(reason: string) {
    setMessage(reason);
    show("failure");
  }
  function edit(value = "", result?: Scan) {
    setScan(result);
    setInput(value);
    setAmount(1);
    show("edit");
  }
  async function recognize(result: Scan) {
    const id = ++job.current;
    show("busy");
    let value = "";
    try {
      value = await (await import("./scan")).read(result);
    } catch {
      value = "";
    }
    if (job.current === id) edit(value, result);
  }
  async function photo(image: File) {
    setFromPhoto(true);
    const id = ++job.current;
    show("busy");
    try {
      const scanner = await import("./scan");
      const bitmap = await createImageBitmap(image);
      let result;
      try {
        result = await scanner.detect(bitmap);
      } finally {
        bitmap.close();
      }
      if (id !== job.current) return;
      if (result.length) {
        setQueue(result.slice(1));
        await recognize(result[0]);
      } else
        fail(
          "QRコードを検出できませんでした。カード裏面を1枚ずつ、番号まで入れて撮影してください。",
        );
    } catch {
      if (id === job.current) fail("写真を開けませんでした。別の写真をお試しください。");
    }
  }
  async function update(key: string, delta: number, code?: string) {
    if (saving) return;
    setSaving(true);
    try {
      await change(key, delta, code);
      setCards(await list());
      if (screen === "edit") search("");
      const [next, ...remaining] = queue;
      setQueue(remaining);
      if (next) void recognize(next);
      else close();
    } catch {
      setStorageError(true);
      close();
    } finally {
      setSaving(false);
    }
  }
  return (
    <main>
      <header>
        <img width="44" src="/favicon.svg" alt="" />
        <h1>
          <small>アイカツアンコール！</small>カードスキャナー
        </h1>
        <button className="icon" aria-label="使い方" onClick={() => show("help")}>
          <CircleHelp />
        </button>
      </header>
      <section className="scanner">
        <div className="stage">
          <img src="/guide.svg" alt="カード裏面のQRコードと番号の位置" />
        </div>
        <h2>カード裏面をスキャン</h2>
        <p>QRコードとカード番号を読み取ります</p>
        <button className="primary" onClick={startCamera}>
          <Camera />
          カメラを起動
        </button>
        <div className="actions">
          <button onClick={() => file.current?.click()}>
            <ImagePlus />
            写真から
          </button>
          <button onClick={() => edit()}>
            <Keyboard />
            手入力
          </button>
        </div>
        <input
          hidden
          type="file"
          aria-label="写真を選択"
          accept="image/*"
          ref={file}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void photo(f);
            e.target.value = "";
          }}
        />
      </section>
      <section className="collection">
        <div className="bar">
          <Layers />
          <h2>コレクション</h2>
          <span>
            <b>{cards.length}</b> 種類 <i /> <b>{cards.reduce((sum, c) => sum + c.count, 0)}</b> 枚
          </span>
        </div>
        {storageError && (
          <p role="alert">
            保存領域にアクセスできません。ブラウザの設定や空き容量を確認してください。
          </p>
        )}
        {!cards.length ? (
          <div className="empty">
            <BookHeart size={34} />
            <p>まだカードがありません</p>
          </div>
        ) : (
          <>
            <label className="search">
              <Search size={18} />
              <input
                type="search"
                placeholder="カード番号で検索"
                aria-label="カード番号で検索"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {!filtered.length && <p>該当するカードがありません</p>}
            {filtered.map((c) => (
              <div className="row" key={c.number}>
                <strong>{c.number}</strong>
                <button
                  disabled={saving}
                  aria-label={c.number + " を減らす"}
                  onClick={() => {
                    if (c.count === 1) {
                      setInput(c.number);
                      show("remove");
                    } else void update(c.number, -1);
                  }}
                >
                  <Minus />
                </button>
                <b>{c.count} 枚</b>
                <button
                  disabled={saving}
                  aria-label={c.number + " を増やす"}
                  onClick={() => update(c.number, 1)}
                >
                  <Plus />
                </button>
              </div>
            ))}
          </>
        )}
      </section>
      <dialog ref={dialog} onCancel={close} aria-label="カード管理">
        <button className="icon close" aria-label="閉じる" onClick={close}>
          <X />
        </button>
        {screen === "help" && (
          <>
            <h2>使い方</h2>
            <p>
              カードを裏返し、下部のQRコードと番号（アクセサリーは右下）を一緒に映します。カメラでは1枚ずつ、写真では検出したカードを順番に確認できます。
            </p>
            <p>
              番号とレアリティを確認し、追加する枚数を選びます。次回から同じQRコードには登録した番号が表示されます。
            </p>
            <p>
              写真は端末内で処理します。所持データはこのブラウザだけに保存され、サイトデータを消すと失われます。
            </p>
          </>
        )}
        {screen === "camera" && (
          <>
            <h2>
              <ScanLine />
              スキャン中
            </h2>
            <CameraView onScan={recognize} onError={fail} />
          </>
        )}
        {screen === "busy" && (
          <>
            <LoaderCircle className="spin" />
            <p role="status">読み取り中…</p>
          </>
        )}
        {screen === "failure" && (
          <>
            <h2>読み取りできません</h2>
            <p role="alert">{message}</p>
            <button className="primary" onClick={retry}>
              <RotateCcw />
              リトライ
            </button>
            {fromPhoto ? (
              <button onClick={startCamera}>カメラを起動</button>
            ) : (
              <button onClick={() => file.current?.click()}>写真を選択</button>
            )}
            <button onClick={() => edit()}>手入力</button>
          </>
        )}
        {screen === "remove" && (
          <>
            <h2>最後の1枚です</h2>
            <p>{number} をコレクションから削除しますか？</p>
            <button disabled={saving} onClick={() => update(number, -1)}>
              削除する
            </button>
            <button onClick={close}>キャンセル</button>
          </>
        )}
        {screen === "edit" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (number) void update(number, amount, scan?.code);
            }}
          >
            <h2>{scan ? "読み取り結果を確認" : "カードを手入力"}</h2>
            {scan && (
              <>
                <img width="190" src={scan.crop.toDataURL()} alt="読み取った番号欄" />
                <p>
                  {input
                    ? "印字と違う場合は修正してください"
                    : "番号を読み取れませんでした。近くで撮り直すか、番号を入力してください。"}
                </p>
              </>
            )}
            {scan && !input && !queue.length && (
              <button type="button" onClick={retry}>
                <RotateCcw />
                リトライ
              </button>
            )}
            {queue.length > 0 && <p>このあと {queue.length} 枚</p>}
            <label>
              カード番号（レアリティを含む）
              <input
                placeholder="例  E1-12 R"
                autoCapitalize="characters"
                autoComplete="off"
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <p>
              {input && !number
                ? "E1-12 R のように入力してください"
                : number && "現在の所持数　" + (found?.count ?? 0) + " 枚"}
            </p>
            <div className="row">
              <strong>追加枚数</strong>
              <button
                type="button"
                aria-label="減らす"
                disabled={amount === 1}
                onClick={() => setAmount(amount - 1)}
              >
                <Minus />
              </button>
              <b>{amount} 枚</b>
              <button type="button" aria-label="増やす" onClick={() => setAmount(amount + 1)}>
                <Plus />
              </button>
            </div>
            <button className="primary" disabled={!number || saving}>
              <Check />
              {amount}枚追加する
            </button>
          </form>
        )}
      </dialog>
    </main>
  );
}
export default App;
