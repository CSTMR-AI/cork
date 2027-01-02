// The real stock adapter: one GET per lookup, cancelled with the call.
export const fetchStock = (base='',fetcher=globalThis.fetch)=>async (code,signal)=>{
  const response = await fetcher(base+'/stock/'+encodeURIComponent(code),{signal})
  if (response.status===404) return null
  if (!response.ok) throw new Error('Stock service returned '+response.status)
  return response.json()
}
