import { useQuery } from '@tanstack/react-query'
import api, {getServerUrl,getUser} from '../api'
import { client } from '../query'
import { listSchema, noteSchema } from './contracts'

export function useBriefNotes(params, enabled = true) {
  return useQuery({
    queryKey:['notes',getServerUrl(),getUser()?.id,'list',params],
    enabled,
    queryFn:async ({signal}) => {
      const res = await api.get('/notes',{signal,params:{view:'brief',...params}})
      const parsed = listSchema.safeParse(res)
      if (!parsed.success) throw Error('笔记列表格式异常')
      return parsed.data
    },
  })
}
export function detailKey(origin,user,id) {
  return ['notes',origin,user,'detail',id]
}
export function fetchNote(key,id) {
  return client.fetchQuery({ queryKey:key, queryFn:async ({signal})=>{
    const response = await api.get('/notes/'+id,{signal})
    return parseNote(response.data,id)
  } })
}
export function parseNote(raw,id) {
  const result = noteSchema.safeParse(raw)
  if (!result.success || String(result.data.id)!==String(id)) throw Error('笔记响应异常')
  return result.data
}
