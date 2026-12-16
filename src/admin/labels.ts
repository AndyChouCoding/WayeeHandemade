import type { Role } from '@/shared';

export const ROLE_LABELS: Record<Role, string> = {
  owner: '擁有者',
  admin: '管理員',
  editor: '編輯',
  viewer: '檢視者',
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'studio.renamed': '修改商家名稱',
  'logo.uploaded': '更新商家 Logo',
  'service-image.uploaded': '更新服務圖片',
  'content-image.uploaded': '上傳內容圖片',
  'course.created': '新增課程',
  'course.updated': '更新課程',
  'course.deleted': '刪除課程',
  'session.created': '新增場次',
  'session.updated': '更新場次',
  'session.cancelled': '取消場次',
  'session.deleted': '刪除場次',
  'site.updated': '更新網站內容',
  'content.created': '新增內容',
  'content.updated': '修改內容',
  'content.status_changed': '變更內容狀態',
  'user.password_changed': '變更密碼',
  'user.password_reset': '重設密碼',
  'member.added': '新增成員',
  'member.role_changed': '變更成員角色',
  'member.removed': '移除成員',
  'settings.updated': '變更商家設定',
  'service.created': '新增服務',
  'service.updated': '修改服務',
  'service.deleted': '刪除服務',
  'service.reordered': '調整服務順序',
  'staff.created': '新增員工',
  'staff.updated': '修改員工',
  'staff.deleted': '刪除員工',
  'staff.reordered': '調整員工順序',
  'schedule.hours_changed': '修改班表',
  'customer.created': '新增顧客',
  'customer.updated': '修改顧客',
  'customer.deleted': '刪除顧客',
  'customer.disabled': '停用顧客',
  'customer.enabled': '重新啟用顧客',
  'booking.created': '新增預約',
  'booking.rescheduled': '預約改期',
  'booking.status_changed': '變更預約狀態',
  'booking.note_changed': '修改預約備註',
  'payment.requested': '建立 LINE Pay 付款',
  'payment.paid': 'LINE Pay 付款完成',
  'payment.failed': 'LINE Pay 付款失敗',
  'payment.cancelled': '取消 LINE Pay 付款',
  'payment.expired': 'LINE Pay 付款逾時',
  'payment.refunded': 'LINE Pay 退款',
  'payment.refund_closed': '標記不再退款',
  'schedule.exception_added': '新增休假／公休',
  'schedule.exception_removed': '刪除休假／公休',
};

/** Weekday names, index 0 = Sunday like the API; WEEK_ORDER lists Monday first. */
export const WEEKDAY_LABELS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const BOOKING_STATUS_LABELS = {
  awaiting_payment: '待付款',
  pending: '待確認',
  confirmed: '已確認',
  cancelled: '已取消',
  completed: '已完成',
  no_show: '未到',
} as const;

export const PAYMENT_STATUS_LABELS = {
  requested: '等待付款',
  paid: '已付款',
  failed: '付款失敗',
  cancelled: '已取消付款',
  expired: '付款逾時',
} as const;
