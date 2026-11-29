/**
 * 分享链接的序列化 / 反序列化
 *
 * 设计要点：
 *  1. 链接必须携带 policy_version，否则政策数据更新后旧链接会静默算出不同结果
 *  2. 版本不匹配时返回明确状态，由 UI 提示"按最新版本重算"，不静默复用
 *  3. 编码用 base64url，避免中文与特殊字符在路径/查询串里的转义差异
 */

import type { UserInput } from '../engine/types.js';

export interface ShareEnvelope {
  /** 编码格式版本 */
  f: 1;
  /** 政策数据版本 */
  v: string;
  /** 输入快照 */
  d: UserInput;
}

export type DecodeResult =
  | { ok: true; input: UserInput; policyVersion: string; stale: boolean }
  | { ok: false; reason: 'missing' | 'malformed' | 'unsupported_format'; detail?: string };

const PARAM = 'p';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const bin = atob(padded + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** 生成查询串（不含 ?） */
export function encodeShare(input: UserInput, policyVersion: string): string {
  const envelope: ShareEnvelope = { f: 1, v: policyVersion, d: input };
  return `${PARAM}=${toBase64Url(JSON.stringify(envelope))}`;
}

/** 生成完整分享 URL */
export function buildShareUrl(baseUrl: string, input: UserInput, policyVersion: string): string {
  const url = new URL(baseUrl, 'https://placeholder.local');
  url.search = encodeShare(input, policyVersion);
  return baseUrl.startsWith('http') ? url.toString() : `${url.pathname}${url.search}`;
}

/**
 * 解析查询串
 * @param search 形如 "?a=1&p=xxx" 或 "p=xxx"
 * @param currentPolicyVersion 当前部署的政策版本，用于判断链接是否过期
 */
export function decodeShare(search: string, currentPolicyVersion: string): DecodeResult {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const encoded = params.get(PARAM);

  if (!encoded) return { ok: false, reason: 'missing' };

  let envelope: ShareEnvelope;
  try {
    envelope = JSON.parse(fromBase64Url(encoded)) as ShareEnvelope;
  } catch (e) {
    return { ok: false, reason: 'malformed', detail: (e as Error).message };
  }

  if (envelope.f !== 1) {
    return { ok: false, reason: 'unsupported_format', detail: `格式版本 ${String(envelope.f)}` };
  }
  if (!envelope.d || typeof envelope.d !== 'object') {
    return { ok: false, reason: 'malformed', detail: '缺少输入快照' };
  }

  return {
    ok: true,
    input: envelope.d,
    policyVersion: envelope.v,
    stale: envelope.v !== currentPolicyVersion,
  };
}
