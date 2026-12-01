import { useCallback, useEffect, useState } from 'react';
import { api, type AuditLog } from '../api';
import DataTable from '../components/DataTable';
import ErrorText from '../components/ErrorText';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { AUDIT_ACTION_LABELS } from '../labels';

function actorName(log: AuditLog, names: Record<string, string>): string {
  if (!log.actorUserId) return '系統';
  return names[log.actorUserId] ?? '（已非成員）';
}

export default function AuditLogs() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [entries, members] = await Promise.all([api.auditLogs(), api.members()]);
      setLogs(entries);
      setNames(Object.fromEntries(members.map((m) => [m.userId, m.name])));
    } catch (err) {
      setError(err);
    }
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <>
      <SectionHeading index="AUDIT" title="操作紀錄" action={<LineButton onClick={() => void load()}>重新整理</LineButton>} />
      <ErrorText error={error} />
      <DataTable
        size="small"
        rows={logs}
        rowKey={(log) => log.id}
        emptyText="尚無紀錄"
        columns={[
          { label: '時間', render: (log) => new Date(log.createdAt).toLocaleString('zh-TW'), sx: { whiteSpace: 'nowrap' } },
          { label: '動作', render: (log) => AUDIT_ACTION_LABELS[log.action] ?? log.action },
          { label: '操作者', render: (log) => actorName(log, names) },
          {
            label: '內容',
            render: (log) => (Object.keys(log.metadata).length ? JSON.stringify(log.metadata) : '—'),
            sx: { fontFamily: 'monospace', fontSize: 12, wordBreak: 'break-all' },
          },
        ]}
      />
    </>
  );
}
