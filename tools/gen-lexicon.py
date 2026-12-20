#!/usr/bin/env python3
"""Build the offline English lexicon (word -> stressed en-us IPA) used by g2p.js.

Sources: CMUdict (ARPAbet, public domain) + google-10000-english (word frequency).
Output: lexicon.js (compact {word: ipa} as an ES module) — checked into the repo so the build is offline.
"""
import json, re, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
CMU = os.environ.get("CMUDICT", "/tmp/cmudict.dict")
FREQ = os.environ.get("FREQ", "/tmp/topwords.txt")
LIMIT = int(os.environ.get("LIMIT", "2000"))

VOWELS = {
    "AA": ("ɑː", "ɑ"), "AE": ("æ", "æ"), "AH": ("ʌ", "ə"), "AO": ("ɔː", "ɔ"),
    "AW": ("aʊ", "aʊ"), "AY": ("aɪ", "aɪ"), "EH": ("ɛ", "ɛ"), "ER": ("ɜː", "ɚ"),
    "EY": ("eɪ", "eɪ"), "IH": ("ɪ", "ɪ"), "IY": ("iː", "i"), "OW": ("oʊ", "oʊ"),
    "OY": ("ɔɪ", "ɔɪ"), "UH": ("ʊ", "ʊ"), "UW": ("uː", "u"),
}
CONS = {
    "B": "b", "CH": "tʃ", "D": "d", "DH": "ð", "F": "f", "G": "ɡ", "HH": "h",
    "JH": "dʒ", "K": "k", "L": "l", "M": "m", "N": "n", "NG": "ŋ", "P": "p",
    "R": "ɹ", "S": "s", "SH": "ʃ", "T": "t", "TH": "θ", "V": "v", "W": "w",
    "Y": "j", "Z": "z", "ZH": "ʒ",
}


def load_cmu():
    d = {}
    with open(CMU, encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.split("#")[0].strip()
            if not line:
                continue
            parts = line.split()
            w = parts[0].lower()
            if not re.fullmatch(r"[a-z]+", w) or "(" in parts[0]:
                continue
            if w in d:
                continue
            d[w] = parts[1:]
    return d


def arpabet_to_ipa(phones):
    # -> list of {ipa, vowel, stress}
    out = []
    for p in phones:
        m = re.fullmatch(r"([A-Z]+)([012])?", p)
        if not m:
            return None
        base, stress = m.group(1), int(m.group(2) or 0)
        if base in VOWELS:
            s, u = VOWELS[base]
            if stress == 0:
                out.append({"ipa": u, "vowel": True, "stress": 0, "base": base})
            elif stress == 2 and base in ("IY", "OW", "UW", "AH", "ER"):
                # weak secondary stress: espeak keeps the reduced quality and drops the mark
                out.append({"ipa": u, "vowel": True, "stress": 0, "base": base})
            else:
                out.append({"ipa": s, "vowel": True, "stress": stress, "base": base})
        elif base in CONS:
            out.append({"ipa": CONS[base], "vowel": False, "stress": 0, "base": base})
        else:
            return None
    if not any(t["vowel"] for t in out):
        return None
    # American flap: T between a stressed vowel and an unstressed vowel -> ɾ
    for i, t in enumerate(out):
        if t["base"] != "T" or t["vowel"]:
            continue
        if i == 0 or i + 1 >= len(out):
            continue
        prev, nxt = out[i - 1], out[i + 1]
        if prev["vowel"] and nxt["vowel"] and nxt["stress"] == 0 and prev["stress"] != 0:
            t["ipa"] = "ɾ"
    s = []
    for t in out:
        if t["vowel"] and t["stress"] == 1:
            s.append("ˈ")
        elif t["vowel"] and t["stress"] == 2:
            s.append("ˌ")
        s.append(t["ipa"])
    return "".join(s)


def main():
    cmu = load_cmu()
    words = []
    seen = set()
    with open(FREQ, encoding="utf-8", errors="replace") as f:
        for line in f:
            w = line.strip().lower()
            if re.fullmatch(r"[a-z]{1,20}", w) and w in cmu and w not in seen:
                seen.add(w)
                words.append(w)
            if len(words) >= LIMIT:
                break
    lex = {}
    for w in words:
        ipa = arpabet_to_ipa(cmu[w])
        if ipa:
            lex[w] = ipa
    # Curated tech / on-device-voice vocabulary that the frequency list misses.
    extra = """synthesis synthesize synthesized sentence sentences demonstration demonstrate
    phoneme phonemes phonetics phonology pronunciation dictionary alphabet syllable vowel consonant
    diphthong linguistics neural network networks model models weights tensor vector matrix
    quantized quantization runtime library module function method algorithm pipeline compiler
    streaming stream chunk chunks frame frames sample samples buffer latency realtime instant
    millisecond milliseconds kilobyte megabyte gigabyte byte bytes bit bits token tokens
    repository repo commit branch merge issue patch diff changelog readme license
    browser worker cloudflare spore github sandbox workspace canvas widget dashboard
    arm aarch64 silicon apple linux android macos ubuntu terminal shell command prompt
    wifi bluetooth usb socket protocol api json html css javascript typescript python rust
    golang deno bun svelte react tailwind markdown yaml toml xml sql database query cache
    auth login logout secret password owner admin guest license apache bsd copyright
    subsystem component service interface enum constant variable parameter argument
    persist persisted memory ram disk duration interval timeout retry retries threshold
    budget cost price cheap cheapest expensive quality quantity digit digits decimal
    binary hex octal character symbol glyph icon logo image video audio speech microphone
    speaker volume frequency hertz kilohertz waveform signal noise filter pitch tone
    conversation thread completion agent agents mission goal scope tick receipt receipts
    notification push alert email screen display monitor keyboard mouse touch gesture
    scroll swipe tap hold press drag drop copy paste undo redo export import upload download
    share link url uri domain host hostname dns ssl tls certificate hash checksum signature
    integrity tamper secure security privacy permission role access grant revoke approve
    approval reject pending complete completed incomplete progress idle busy paused stopped
    crashed recovered healthy unhealthy alive dead reachable unreachable available unavailable
    enabled disabled active inactive visible hidden toggle switch enable disable reset clear
    iterate recursive recursion linear nonlinear trivial obvious internal external global local
    static dynamic mutable immutable append prepend insert delete remove allocate overflow
    underflow boundary coverage route router endpoint header payload quota spend
    nineteen eighteen seventeen sixteen fifteen fourteen thirteen twelve eleven
    forty fifty sixty seventy eighty ninety hundred thousand million billion
    tomorrow yesterday afternoon evening goodbye okay maybe sure great awesome perfect
    listening hearing waveform pause resume playing quiet loud speaking talking
    zero one two three four five six seven eight nine ten twenty thirty
    produce produces produced product products project projects program programs
    photosynthesis mechanics mechanical verify verified verifying specific specifically
    technology technical chemistry chemical school character echo stomach anchor chaos
    chord chorus christmas archive architect ache psychology psychological biology
    biological geology logical typical basically physically medically policy politics
    political economy economic economics community communities security secure
    fifty forty ninety number numbers speaking spoken""".split()
    for w in extra:
        if w not in lex and w in cmu:
            ipa = arpabet_to_ipa(cmu[w])
            if ipa:
                lex[w] = ipa
    # Hand-verified overrides (from the original page lexicon), always win.
    overrides = {
        "hello": "həlˈoʊ", "world": "wˈɜːld", "system": "sˈɪstəm", "zero": "zˈɪɹoʊ",
        "thirty": "θˈɜːɾi", "dollar": "dˈɑːlɚ", "handheld": "hˈændhɛld", "thermal": "θˈɜːməl",
        "allow": "əlˈaʊ", "limit": "lˈɪmɪt", "abort": "əbˈɔːɹt", "voice": "vˈɔɪs",
        "offline": "ˈɔːflaɪn", "battery": "bˈæɾɚi", "spore": "spˈɔːɹ", "maxwell": "mˈækswɛl",
        "silent": "sˈaɪlənt", "critical": "kɹˈɪɾɪkəl", "computer": "kəmpjˈuːɾɚ",
        "local": "lˈoʊkəl", "edge": "ˈɛdʒ", "cloud": "klˈaʊd", "token": "tˈoʊkən",
        "phoneme": "fˈoʊniːm", "streaming": "stɹˈiːmɪŋ", "stream": "stɹˈiːm",
        "piper": "pˈaɪpɚ", "cartridge": "kˈɑːɹtɹɪdʒ", "latency": "lˈeɪtənsi",
        "r36s": "ɑːɹ θˈɜːɾi sˈɪks", "s0": "ˈɛs zˈɪɹoʊ", "g2p": "dʒˈiː tˈuː pˈiː",
        "the": "ðə", "a": "ə", "to": "tə", "of": "ʌv", "and": "ænd", "or": "ɔːɹ",
        "for": "fɔːɹ", "with": "wɪð", "is": "ɪz", "are": "ɑːɹ", "was": "wʌz",
        "be": "biː", "this": "ðˈɪs", "that": "ðˈæt", "they": "ðˈeɪ", "then": "ðˈɛn",
        "them": "ðˈɛm", "there": "ðˈɛɹ", "these": "ðˈiːz", "those": "ðˈoʊz",
        "than": "ðˈæn", "though": "ðˈoʊ", "an": "æn", "in": "ɪn", "on": "ˈɑːn",
        "cloudflare": "klˈaʊdfleɹ", "deepseek": "dˈiːpsiːk", "sano": "sˈɑːnoʊ",
        "s0": "ˈɛs zˈɪɹoʊ", "tts": "tˈiː tˈiː ˈɛs", "cmu": "sˈiː ˈɛm jˈuː",
    }
    lex.update(overrides)
    out = os.path.join(HERE, "..", "lexicon.js")
    body = json.dumps(lex, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    with open(out, "w", encoding="utf-8") as f:
        f.write("// generated by tools/gen-lexicon.py from CMUdict + google-10000-english; do not edit by hand\n")
        f.write("// word -> stressed en-us IPA (espeak en-us phoneme set, matches piper-phoneme-config.json)\n")
        f.write("export const LEXICON = " + body + ";\n")
    print(f"lexicon: {len(lex)} words, {os.path.getsize(out)} bytes -> {os.path.normpath(out)}")


if __name__ == "__main__":
    main()
