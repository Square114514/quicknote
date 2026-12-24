import {z} from 'zod'

const label = z.string().trim().min(1).max(256)
export type Branch = {title:string,children?:Branch[]}
function branch(depth:number):z.ZodType<Branch> {
  return z.object({title:label,children:depth ? z.array(branch(depth-1)).max(40).optional() :
    z.array(z.never()).max(0).optional()})
}
const tree = branch(7)
const id = z.union([z.string(),z.number()])
const graph = z.object({
  nodes:z.array(z.object({id,label,category:z.string().optional(),size:z.number().min(0).max(10).optional()})).max(100),
  edges:z.array(z.object({source:id,target:id,label:z.string().optional()})).max(300).optional(),
})
export function parseTree(data:unknown) {
  const result = tree.safeParse(data)
  if (!result.success) throw Error('思维导图结构异常，请重新生成')
  return result.data
}
export function parseGraph(data:unknown) {
  const result = graph.safeParse(data)
  if (!result.success) throw Error('知识图谱结构异常，请重新生成')
  return result.data
}
