export function nextReminder(item:{repeat_type:string, repeat_weekday?:number|null}, at:Date) {
  const next = new Date(at)
  if (item.repeat_type === 'daily') next.setDate(next.getDate()+1)
  else if (item.repeat_type === 'weekly' && item.repeat_weekday != null) {
    const delta = (item.repeat_weekday-next.getDay()+7)%7 || 7
    next.setDate(next.getDate()+delta)
  } else return null
  return next.toISOString()
}
