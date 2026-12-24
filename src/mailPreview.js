export async function previewMail(request, count, call, active) {
  const fetchPreview = payload => call('previewStaticMail', payload);
  if (!(request.fullHistory && request.includeImages && count >= 3)) {
    try {
      return { result: await fetchPreview(request), separate: false };
    } catch (error) {
      if (!active() || !request.includeImages || !count ||
          !['NETWORK','TIMEOUT','BAD_JSON'].includes(error.code)) throw error;
    }
  }
  return { result: await fetchPreview({...request, includeImages:false}), separate:true };
}
