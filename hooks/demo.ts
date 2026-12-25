// The sample rows `/your-turn demo` shows in place of the person's sessions:
// one invented piece of development work per state, so every group fits on one
// screen. Nothing here is read from the app or judged by the model.

import type { YourTurnRow } from '../types'
import type { Language } from './strings'

/** A row without its id and time: the id is its place in the list, the time is so many minutes before now. */
type Sample = Omit<YourTurnRow, 'id' | 'lastActivityAt'> & { minutesAgo: number }

const SAMPLES: Record<Language, readonly Sample[]> = {
  en: [
    // Waiting on the person: the checker looked for the push and did not find it.
    {
      kind: 'blocked',
      title: 'Fix the flaky login test',
      minutesAgo: 12,
      verdict: 'todo',
      action: 'Approve pushing the fix branch',
      reason: 'The fix is committed locally; Claude asked before pushing',
      verify: 'Look on GitHub for a push to fix/login-flake after the last activity',
      verified: 'not_done',
      evidence: 'No push to fix/login-flake on GitHub since the last activity',
    },
    // Waiting on the person, with nothing a checker could look up.
    {
      kind: 'unseen',
      title: 'Draft the v2.3 release notes',
      minutesAgo: 64,
      verdict: 'todo',
      action: 'Read the draft and publish the release',
      reason: 'The notes are drafted; publishing was left to you',
    },
    {
      kind: 'review',
      title: 'Move the config loader to TOML',
      minutesAgo: 125,
      verdict: 'unclear',
      detail: 'Opened the pull request with the migration; the tests pass.',
    },
    {
      kind: 'blocked',
      title: 'Speed up the CI cache restore',
      minutesAgo: 190,
      verdict: 'offer',
      action: 'Use the same cache key in the nightly workflow',
    },
    {
      kind: 'unseen',
      title: 'Rename the helper modules',
      minutesAgo: 305,
      verdict: 'unclear',
      detail: 'Renamed 14 modules and updated every import; the build is green.',
    },
    // The action was found carried out: listed as confirmed.
    {
      kind: 'blocked',
      title: 'Bump dependencies for the security advisory',
      minutesAgo: 1500,
      verdict: 'todo',
      action: 'Ask in #dev for a review of the upgrade PR',
      verify: 'Search Slack #dev for the review request after the last activity',
      verified: 'done',
      evidence: 'Found the review request in #dev, posted after the last activity',
    },
    { kind: 'running', title: 'Profile the import pipeline', minutesAgo: 1 },
  ],
  ja: [
    {
      kind: 'blocked',
      title: 'ログインテストの不安定さを直す',
      minutesAgo: 12,
      verdict: 'todo',
      action: '修正ブランチの push を承認する',
      reason: '修正はローカルにコミット済みで、push の前に確認を求めている',
      verify: '最後の活動より後に fix/login-flake への push が GitHub にあるか探す',
      verified: 'not_done',
      evidence: '最後の活動より後に fix/login-flake への push は GitHub に無かった',
    },
    {
      kind: 'unseen',
      title: 'v2.3 のリリースノートを下書きする',
      minutesAgo: 64,
      verdict: 'todo',
      action: '下書きを読んでリリースを公開する',
      reason: '下書きは済んでいて、公開はユーザーの手作業として残っている',
    },
    {
      kind: 'review',
      title: '設定ローダーを TOML に移行する',
      minutesAgo: 125,
      verdict: 'unclear',
      detail: '移行のプルリクエストを作成済み。テストは通っている。',
    },
    {
      kind: 'blocked',
      title: 'CI のキャッシュ復元を速くする',
      minutesAgo: 190,
      verdict: 'offer',
      action: '夜間ワークフローでも同じキャッシュキーを使う',
    },
    {
      kind: 'unseen',
      title: 'ヘルパーモジュールの名前を整理する',
      minutesAgo: 305,
      verdict: 'unclear',
      detail: '14 モジュールを改名し、import をすべて更新した。ビルドは通っている。',
    },
    {
      kind: 'blocked',
      title: 'セキュリティ勧告に合わせて依存を更新する',
      minutesAgo: 1500,
      verdict: 'todo',
      action: '#dev でアップグレード PR のレビューを依頼する',
      verify: '最後の活動より後に Slack の #dev にレビュー依頼があるか探す',
      verified: 'done',
      evidence: '最後の活動より後に #dev でレビュー依頼を確認',
    },
    { kind: 'running', title: 'インポート処理をプロファイルする', minutesAgo: 1 },
  ],
}

/** The sample rows in one language, their times counted back from `now`. */
export const demoRows = (language: Language, now: number): YourTurnRow[] =>
  SAMPLES[language].map(({ minutesAgo, ...row }, i) => ({
    ...row,
    id: `demo_${i + 1}`,
    lastActivityAt: now - minutesAgo * 60_000,
  }))
