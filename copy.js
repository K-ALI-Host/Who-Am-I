document.getElementById('copy').addEventListener('click', async () => {
  const said = document.getElementById('said');
  try { await navigator.clipboard.writeText('ali@mechatech.me'); said.textContent = 'Email copied'; }
  catch { said.textContent = 'Copying is blocked here. Select the address instead.'; }
});
