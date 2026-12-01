import Alert from '@mui/material/Alert';
import { ApiError } from '../api';

const STATUS_TEXT: Record<number, string> = {
  401: '登入已失效，請重新登入',
  403: '沒有權限執行此操作',
  404: '找不到資料',
  409: '資料已存在',
};

const CODE_TEXT: Record<string, string> = {
  FEATURE_NOT_ENABLED: '目前的方案不包含此功能，請聯絡平台升級方案',
  FEATURE_LIMIT_REACHED: '已達方案上限，請聯絡平台升級方案',
  BOOKING_CONFLICT: '這位員工在該時段已有預約（含前後緩衝）',
  BOOKING_NOT_ACTIVE: '已取消、完成或未到的預約不能改期',
  INVALID_STATUS_CHANGE: '這個預約不能變更為該狀態',
  CUSTOMER_EXISTS: '已有顧客使用這個電話或 Email',
  IN_USE: '已有預約使用，無法刪除；請改為停用',
  BOOKING_UNAVAILABLE: '無法建立預約；若是停用顧客，請先到顧客頁重新啟用',
  CURRENCY_IN_USE: '已有服務以目前幣別定價，無法變更幣別；請先刪除所有服務',
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.code && CODE_TEXT[err.code]) return CODE_TEXT[err.code]!;
  if (err instanceof ApiError) return STATUS_TEXT[err.status] ? `${STATUS_TEXT[err.status]}（${err.message}）` : err.message;
  return err instanceof Error ? err.message : String(err);
}

export default function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <Alert severity="error" variant="outlined" sx={{ mb: 3 }}>
      {errorMessage(error)}
    </Alert>
  );
}
