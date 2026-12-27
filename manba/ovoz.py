"""Zaxira ovoz: barcha soʻz, gap va misollarni turkcha ovozda audio/*.mp3 ga yozadi.

Ilova avval qurilmaning oʻz turkcha ovozini ishlatadi; bu fayllar turkcha ovozi yoʻq qurilmalar uchun.

Ishlatish (repozitoriy ildizidan):
    python3 -m venv .venv && .venv/bin/pip install piper-tts numpy
    .venv/bin/python manba/ovoz.py
    node manba/ilova.js

Ovoz: Piper TTS, tr_TR-fettah-medium (turk soʻzlovchisi yozuvlari, CC0: tijoratda ham erkin).
Urgʻu: manba/talaffuz.txt dagi qoʻlda tekshirilgan urgʻu ishlatiladi. Skript talaffuz.txt ni OʻZGARTIRMAYDI.
"""
import json
import os
import re
import subprocess
import tarfile
import urllib.request
from multiprocessing import Pool

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL_DIR = os.environ.get('PIPER_MODEL_DIR', os.path.join(ROOT, '.venv', 'voices'))
NAME = 'vits-piper-tr_TR-fettah-medium'
MODEL = os.path.join(MODEL_DIR, NAME, 'tr_TR-fettah-medium.onnx')
MODEL_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/' + NAME + '.tar.bz2'
RATE = 22050
PER_FILE = {'w': 40, 'x': 100}    # soʻzlar: 2 ta dars bitta faylda; gaplar: 2 ta darsniki bitta faylda
GAP = 0.25
PAD = 0.06
VOWELS = 'aeɯioœuyɑɛɪʊʌəɔøæ'
# Gap ichida urgʻu olmaydigan soʻzlar
CLITIC = {'ile', 'ise', 'iken', 'bile', 'için', 'gibi', 'kadar', 'göre'}
low = lambda s: s.replace('İ', 'i').replace('I', 'ı').lower()

voice = None
stress = {}


def phonemes(text):
    return [''.join(p) for p in voice.phonemize(text)]


def restress(ph, ipa):
    """espeak urgʻusini talaffuz.txt dagi boʻgʻinga koʻchiradi."""
    bare = ph.replace('ˈ', '').replace('ˌ', '')
    pos = [i for i, c in enumerate(bare) if c in VOWELS]
    if 'ˈ' not in ipa or len(pos) != sum(c in VOWELS for c in ipa):
        return ph
    k = sum(c in VOWELS for c in ipa[:ipa.index('ˈ')])
    return bare[:pos[k]] + 'ˈ' + bare[pos[k]:]


def init():
    global voice
    import onnxruntime
    from piper import PiperVoice
    so = onnxruntime.SessionOptions
    onnxruntime.SessionOptions = lambda: _one_thread(so())
    voice = PiperVoice.load(MODEL)
    onnxruntime.SessionOptions = so
    for line in open(os.path.join(ROOT, 'manba', 'talaffuz.txt'), encoding='utf8'):
        w, _, ipa = line.strip().partition('|')
        if not w or ' ' in w or low(w) in CLITIC:
            continue
        ph = ''.join(phonemes(w))
        stress.setdefault(ph.replace('ˈ', '').replace('ˌ', ''), restress(ph, ipa.strip('/')))


def _one_thread(o):
    o.intra_op_num_threads = 1
    return o


def say(text, scale):
    from piper import SynthesisConfig
    cfg = SynthesisConfig(length_scale=scale, noise_scale=0.4, noise_w_scale=0.4)
    out = []
    single = ' ' not in text
    for ph in phonemes(text):
        parts = re.split(r'([\s.,!?;:…"“”«»()]+)', ph)
        for i in range(0, len(parts), 2):
            bare = parts[i].replace('ˈ', '').replace('ˌ', '')
            # «Konuşma!» (gapirma!) buyrugʻida urgʻu boshqa boʻgʻinda: gap oxiridagi -ma/-me ga tegilmaydi
            last = i + 2 >= len(parts) or bool(re.search(r'[.!?]', parts[i + 1]))
            if bare in stress and (single or not (last and re.search(r'm[aɑeɛ]$', bare))):
                parts[i] = stress[bare]
        ph = ''.join(parts)
        if not re.search(r'[.!?…]\s*$', ph):
            ph += '.'
        a = voice.phoneme_ids_to_audio(voice.phonemes_to_ids(list(ph)), cfg)
        out += [np.asarray(a[0] if isinstance(a, tuple) else a, np.float32).ravel(), np.zeros(int(.12 * RATE), np.float32)]
    a = np.concatenate(out[:-1])
    a = a / max(1e-6, np.abs(a).max()) * 0.89
    loud = np.flatnonzero(np.abs(a) > 0.011)
    keep = int(0.02 * RATE)
    return a[max(0, loud[0] - keep):loud[-1] + keep]


def write_chunk(job):
    name, texts, scale = job
    pcm, spans, n = [np.zeros(int(.3 * RATE), np.float32)], [], int(.3 * RATE)
    for t in texts:
        a = say(t, scale)
        spans.append([round(n / RATE - PAD, 3), round(len(a) / RATE + 2 * PAD, 3)])
        gap = np.zeros(int(GAP * RATE), np.float32)
        pcm += [a, gap]
        n += len(a) + len(gap)
    data = (np.concatenate(pcm + [np.zeros(int(.3 * RATE), np.float32)]) * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(RATE), '-ac', '1', '-i', '-',
                    '-codec:a', 'libmp3lame', '-b:a', '24k', os.path.join(ROOT, 'audio', name)], input=data, check=True)
    return spans


def extra_texts(have):
    """Grammatika misollari/savollari va sahifa.html dagi qoida (RULES) hamda tovush (SOUNDS) misollari."""
    texts = ['Merhaba! Haydi Türkçe öğrenelim.']
    for g in json.load(open(os.path.join(ROOT, 'grammatika.json'), encoding='utf8')):
        texts += [e[0] for e in g['ex']]
        for q in g['q']:     # sahifadagi gSpoken bilan bir xil
            full = q[0].replace('___', q[1][q[2]], 1).split('→')[-1]
            texts.append(re.sub(r'\s*\([^)]*\)', '', full).strip())
    page = open(os.path.join(ROOT, 'manba', 'sahifa.html'), encoding='utf8').read()
    rules = page[page.index('const RULES = ['):page.index('const SOUNDS = [')]
    sounds = page[page.index('const SOUNDS = ['):page.index('function renderSounds')]
    texts += re.findall(r"\['([^']+)', '", rules)
    for ex in re.findall(r"ex: \[([^\]]*)\]", sounds):
        texts += re.findall(r"'([^']+)'", ex)
    return [t for t in dict.fromkeys(texts) if t and t not in have]


def main():
    if not os.path.exists(MODEL):
        os.makedirs(MODEL_DIR, exist_ok=True)
        tmp, _ = urllib.request.urlretrieve(MODEL_URL)
        with tarfile.open(tmp) as t:
            t.extractall(MODEL_DIR, filter='data')
    words = json.load(open(os.path.join(ROOT, 'words.json'), encoding='utf8'))
    sentences = json.load(open(os.path.join(ROOT, 'sentences.json'), encoding='utf8'))
    extra = extra_texts({w[0] for w in words} | {r[0] for r in sentences})
    jobs, keys = [], []

    def add(name, kind, ids, texts, scale):
        jobs.append((name, texts, scale))
        keys.append((kind, ids))
    for n in range(0, len(words), PER_FILE['w']):
        ids = range(n, min(len(words), n + PER_FILE['w']))
        add('w%03d.mp3' % (n // PER_FILE['w']), 'w', ids, [words[i][0] for i in ids], 1.25)
    blocks = {}
    for i, r in enumerate(sentences):
        blocks.setdefault((r[2] + 1) // 2 if r[2] else 0, []).append(i)
    for b, ids in sorted(blocks.items()):
        add('d%03d.mp3' % b, 's', ids, [sentences[i][0] for i in ids], 1.1)
    for n in range(0, len(extra), PER_FILE['x']):
        part = extra[n:n + PER_FILE['x']]
        add('x%02d.mp3' % (n // PER_FILE['x']), 'x', part, part, 1.1)

    index = {'v': 3, 'files': [j[0] for j in jobs], 'w': [None] * len(words), 's': [None] * len(sentences), 'x': {}}
    os.makedirs(os.path.join(ROOT, 'audio'), exist_ok=True)
    with Pool(os.cpu_count(), init) as pool:
        for fi, spans in enumerate(pool.imap(write_chunk, jobs)):
            kind, ids = keys[fi]
            for i, sp in zip(ids, spans):
                index[kind][i] = [fi] + sp
            if fi % 25 == 0:
                print(fi, '/', len(jobs), flush=True)
    with open(os.path.join(ROOT, 'audio', 'index.json'), 'w', encoding='utf8') as f:
        json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
    print('audio: %d fayl, %.1f MB' % (len(jobs), sum(os.path.getsize(os.path.join(ROOT, 'audio', j[0])) for j in jobs) / 1e6))


if __name__ == '__main__':
    main()
