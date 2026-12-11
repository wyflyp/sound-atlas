# -*- coding: utf-8 -*-
"""生成声音地图册的 3 个预置示例声音（纯 numpy 合成，无外部素材、无版权风险）。

这三段是【合成示例 · 非真实录音】，界面必须这样标注。它们的作用是：
评委不录音也能看到完整分析流程。所以三段要在频谱、响度起伏、瞬态密度、
周期规律上真正拉开差距，否则分析结果会长得一样，演示就失去意义。
"""
import os
import numpy as np
import wave

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), "..", "dist", "assets")


def rng(seed):
    return np.random.default_rng(seed)


def env_modulate(x, rate_hz, depth, r, freq_jitter=0.0):
    """用若干随机相位的正弦叠加做幅度调制，模拟"活的声音"的起伏。"""
    n = x.size
    t = np.arange(n) / SR
    m = np.ones(n)
    for _ in range(6):
        f = abs(r.normal(rate_hz, freq_jitter or rate_hz / 2)) + 0.05
        m += depth * np.sin(2 * np.pi * f * t + r.uniform(0, 2 * np.pi))
    return x * np.clip(m / np.abs(m).max(), 0, 1)


def band_noise(n, r, lo, hi):
    """白噪声经频域带通掩码。"""
    w = r.standard_normal(n)
    spec = np.fft.rfft(w)
    fr = np.fft.rfftfreq(n, 1 / SR)
    spec[(fr < lo) | (fr > hi)] = 0
    return np.fft.irfft(spec, n)


def clicks(n, r, count, decay, lo, hi, amp=1.0):
    """随机瞬态：撞击、雨点、报站提示。"""
    out = np.zeros(n)
    idx = r.integers(0, n, size=count)
    for i in idx:
        ln = int(decay * SR)
        seg = out[i:min(i + ln, n)]
        if seg.size < 8:
            continue
        k = np.arange(seg.size) / SR
        tone = np.sin(2 * np.pi * r.uniform(lo, hi) * k) * np.exp(-k * r.uniform(6, 40))
        seg += tone * amp * r.uniform(0.4, 1.0)
    return out


def normalize(x, peak=0.85):
    m = np.abs(x).max()
    return x * (peak / m) if m > 0 else x


def write_wav(name, x):
    path = os.path.join(OUT, name)
    pcm = (normalize(x) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f"  {name:24s} {x.size / SR:5.1f}s  {os.path.getsize(path) / 1024:7.0f} KB")


def market(sec, r):
    """清晨菜市场：人声 chatter 中频带 + 密集不规则起伏 + 金属碰撞 + 电动车低频。"""
    n = int(sec * SR)
    chatter = band_noise(n, r, 300, 3200)
    chatter = env_modulate(chatter, 9, 0.55, r, freq_jitter=4)
    crowd = band_noise(n, r, 80, 500) * 0.5
    clang = clicks(n, r, count=26, decay=0.35, lo=1200, hi=4200, amp=0.5)
    rumble = band_noise(n, r, 40, 160) * 0.35
    x = chatter * 0.9 + crowd + clang + rumble
    return x + r.standard_normal(n) * 0.004


def rain(sec, r):
    """雨天窗边：高频密集雨点 + 稳定低噪基底 + 偶尔一滴大的。"""
    n = int(sec * SR)
    drops = clicks(n, r, count=900, decay=0.02, lo=2500, hi=9000, amp=0.32)
    hiss = band_noise(n, r, 1800, 9500) * 0.42
    base = band_noise(n, r, 60, 300) * 0.30
    big = clicks(n, r, count=14, decay=0.09, lo=700, hi=2600, amp=0.55)
    x = drops + hiss + base + big
    return x + r.standard_normal(n) * 0.006


def metro(sec, r):
    """深夜末班车：低频轰鸣缓慢起伏 + 固定间隔的轨道接缝撞击 + 远处电子提示音。"""
    n = int(sec * SR)
    t = np.arange(n) / SR
    swell = 0.55 + 0.45 * np.sin(2 * np.pi * t / 7.0)
    roar = band_noise(n, r, 45, 420) * swell
    joints = np.zeros(n)
    period = int(1.15 * SR)
    for i in range(period, n, period):
        k = np.arange(min(int(0.12 * SR), n - i)) / SR
        joints[i:i + k.size] += np.sin(2 * np.pi * 180 * k) * np.exp(-k * 34) * 0.7
    chime = np.zeros(n)
    for start in (int(4.0 * SR), int(11.5 * SR)):
        k = np.arange(int(1.4 * SR)) / SR
        seg = (np.sin(2 * np.pi * 990 * k) + 0.6 * np.sin(2 * np.pi * 1320 * k)) * np.exp(-k * 2.2)
        chime[start:start + seg.size] += seg * 0.22
    brake = band_noise(n, r, 1400, 5200) * 0.16 * (0.5 + 0.5 * np.sin(2 * np.pi * t / 9.0))
    x = roar + joints + chime + brake
    return x + r.standard_normal(n) * 0.003


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    r = rng(20261129)
    print("生成预置示例声音（合成，非真实录音）：")
    write_wav("preset-market.wav", market(14, r))
    write_wav("preset-rain.wav", rain(12, r))
    write_wav("preset-metro.wav", metro(15, r))
