'use client';
import { useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useProgram } from '@/hooks/useProgram';
import { PublicKey, SystemProgram } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import BN from 'bn.js';
import { USDC_MINT } from '@/lib/programId';

function OddsSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="flex justify-between text-xs text-zinc-400 mb-1">
        <span>YES: {value}&cent;</span>
        <span>NO: {100 - value}&cent;</span>
      </div>
      <input
        type="range"
        min="5"
        max="95"
        value={value}
        onChange={e => onChange(parseInt(e.target.value))}
        className="w-full accent-violet-500"
      />
      <div className="flex justify-between text-xs text-zinc-600 mt-0.5">
        <span>Unlikely (5&cent;)</span>
        <span>50/50</span>
        <span>Likely (95&cent;)</span>
      </div>
    </div>
  );
}

const DURATION_OPTIONS = [
  { value: 'daily', label: 'Daily', hint: 'Closes 24 hours after creation.' },
  { value: 'weekly', label: 'Weekly', hint: 'Closes 7 days after creation.' },
  { value: 'monthly', label: 'Monthly', hint: 'Set custom end date.' },
] as const;

export default function CreateMarketPage() {
  const { publicKey } = useWallet();
  const { program } = useProgram();

  const [question, setQuestion] = useState('');
  const [outcomeYes, setOutcomeYes] = useState('');
  const [outcomeNo, setOutcomeNo] = useState('');
  const [yesPriceCents, setYesPriceCents] = useState(50);
  const [chartFrequency, setChartFrequency] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [monthlyDeadline, setMonthlyDeadline] = useState(
    new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 16)
  );
  const [marketId, setMarketId] = useState(Math.floor(Math.random() * 1000000));

  const [resolutionCriteria, setResolutionCriteria] = useState('');
  const [polymarketTitle, setPolymarketTitle] = useState('');
  const [polymarketUrl, setPolymarketUrl] = useState('');

  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [imageA, setImageA] = useState<File | null>(null);
  const [imageB, setImageB] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  const [isFeatured, setIsFeatured] = useState(false);
  const [featuredImage, setFeaturedImage] = useState<File | null>(null);
  const [newsSnippet, setNewsSnippet] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleImageSelect = (file: File | null, setter: (f: File | null) => void) => {
    setImageError(null);
    if (!file) { setter(null); return; }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setImageError('Only JPEG, PNG, and WebP images are allowed.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setImageError('Image must be under 2MB.');
      return;
    }
    setter(file);
  };

  const computeDeadlineMs = (): number => {
    if (chartFrequency === 'daily') return Date.now() + 24 * 3600 * 1000;
    if (chartFrequency === 'weekly') return Date.now() + 168 * 3600 * 1000;
    return new Date(monthlyDeadline).getTime();
  };

  const handleCreate = async () => {
    if (!program || !publicKey) return;
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const marketIdBuf = Buffer.alloc(8);
      marketIdBuf.writeBigUInt64LE(BigInt(marketId));

      const [globalStatePda] = PublicKey.findProgramAddressSync([Buffer.from('config')], program.programId);
      const [marketPda] = PublicKey.findProgramAddressSync([Buffer.from('market'), marketIdBuf], program.programId);
      const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), marketIdBuf], program.programId);
      const [vaultAuthPda] = PublicKey.findProgramAddressSync([Buffer.from('vault_authority'), marketIdBuf], program.programId);
      const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), marketIdBuf], program.programId);
      const [yesMintPda] = PublicKey.findProgramAddressSync([Buffer.from('yes_mint'), marketIdBuf], program.programId);
      const [noMintPda] = PublicKey.findProgramAddressSync([Buffer.from('no_mint'), marketIdBuf], program.programId);

      const resolutionDeadline = new BN(Math.floor(computeDeadlineMs() / 1000));

      // Pre-flight: verify connected wallet is the admin
      const conn = program.provider.connection;
      const globalStateAccount = await (program.account as any).globalState.fetch(globalStatePda);
      if (!globalStateAccount.admin.equals(publicKey)) {
        throw new Error(
          `Connected wallet (${publicKey.toBase58().slice(0, 8)}...) is not the admin. ` +
          `Expected: ${globalStateAccount.admin.toBase58().slice(0, 8)}...`
        );
      }

      // Pre-flight: verify USDC mint exists on-chain
      const mintInfo = await conn.getAccountInfo(USDC_MINT);
      if (!mintInfo) {
        throw new Error(
          `USDC mint ${USDC_MINT.toBase58().slice(0, 8)}... not found on-chain. ` +
          `Run scripts/init-devnet.ts to create a fresh mint and update programId.ts.`
        );
      }

      const createMarketArgs = {
          question,
          outcomes: [outcomeYes || 'YES', outcomeNo || 'NO'],
          oracleSource: {
            chartRegion: 'us',
            chartFrequency,
            chartDate: new Date().toISOString().split('T')[0],
            chartCategory: 'songs',
          },
          resolutionDeadline,
          tradingHaltOffset: new BN(3600),
          yesPriceBps: yesPriceCents * 100,
      };

      const accounts = {
          admin: publicKey,
          globalState: globalStatePda,
          market: marketPda,
          pool: poolPda,
          vaultAuthority: vaultAuthPda,
          vault: vaultPda,
          usdcMint: USDC_MINT,
          yesMint: yesMintPda,
          noMint: noMintPda,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
      } as any;

      // Upload images first — abort if this fails
      const imgForm = new FormData();
      imgForm.append('marketId', marketId.toString());
      imgForm.append('coverImage', coverImage!);
      imgForm.append('imageA', imageA!);
      imgForm.append('imageB', imageB!);
      const imgRes = await fetch('/api/market-images', { method: 'POST', body: imgForm });
      if (!imgRes.ok) {
        const imgErr = await imgRes.json().catch(() => null);
        throw new Error(`Image upload failed: ${imgErr?.error || imgRes.statusText}`);
      }

      // Pre-flight simulation
      const simTx = await program.methods
        .createMarket(new BN(marketId), createMarketArgs)
        .accounts(accounts)
        .transaction();
      simTx.feePayer = publicKey;
      const latestBlockhash = await conn.getLatestBlockhash();
      simTx.recentBlockhash = latestBlockhash.blockhash;
      const sim = await conn.simulateTransaction(simTx);
      console.log("CREATE MARKET SIM LOGS:", JSON.stringify(sim.value.logs, null, 2));
      console.log("CREATE MARKET SIM ERROR:", sim.value.err);

      if (sim.value.err) {
        throw new Error(`Simulation failed: ${JSON.stringify(sim.value.err)}\nLogs: ${sim.value.logs?.join('\n')}`);
      }

      // Execute transaction
      const txSig = await program.methods
        .createMarket(new BN(marketId), createMarketArgs)
        .accounts(accounts)
        .rpc();

      // Post-TX: confirm and verify the market account exists
      await conn.confirmTransaction(txSig, 'confirmed');
      const marketAccount = await conn.getAccountInfo(marketPda);
      if (!marketAccount) {
        throw new Error(
          'Market account not found after TX confirmation. Check simulation logs in console.'
        );
      }

      setSuccess(`Market created! TX: ${txSig.slice(0, 16)}... | Market ID: ${marketId}`);

      if (resolutionCriteria.trim()) {
        await fetch('/api/resolution-criteria', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ marketId, criteria: resolutionCriteria.trim() }),
        });
      }

      if (polymarketTitle && polymarketUrl) {
        await fetch('/api/related-markets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ marketId, title: polymarketTitle, url: polymarketUrl }),
        });
      }

      if (isFeatured && featuredImage && newsSnippet.trim()) {
        const featForm = new FormData();
        featForm.append('marketId', marketId.toString());
        featForm.append('newsSnippet', newsSnippet.trim());
        featForm.append('featuredImage', featuredImage);
        const featRes = await fetch('/api/featured', { method: 'POST', body: featForm });
        if (!featRes.ok) {
          console.error('Featured market save failed:', await featRes.text());
        }
      }

    } catch (e: any) {
      setError(e?.message || 'Failed to create market');
    } finally {
      setLoading(false);
    }
  };

  const durationHint = DURATION_OPTIONS.find(d => d.value === chartFrequency)?.hint;

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold text-white mb-6">Create Market</h1>

      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        {/* Question */}
        <div>
          <label className="text-zinc-400 text-xs uppercase tracking-wider mb-1.5 block">Market Question</label>
          <textarea
            value={question}
            onChange={e => setQuestion(e.target.value)}
            placeholder="e.g., Who charts higher on US Spotify Daily tomorrow?"
            rows={2}
            className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-violet-500 resize-none"
          />
        </div>

        {/* Market Cover Image */}
        <div>
          <label className="text-zinc-400 text-xs uppercase tracking-wider mb-1.5 block">Market Cover Image (optional)</label>
          <div className="flex items-center gap-3">
            {coverImage && (
              <img src={URL.createObjectURL(coverImage)} alt="" className="w-16 h-16 rounded-lg object-cover ring-1 ring-zinc-600" />
            )}
            <div className="flex-1">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={e => handleImageSelect(e.target.files?.[0] ?? null, setCoverImage)}
                className="w-full text-xs text-zinc-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:bg-zinc-700 file:text-zinc-300"
              />
            </div>
            {coverImage && (
              <button type="button" onClick={() => setCoverImage(null)} className="text-xs text-red-400 hover:text-red-300">Remove</button>
            )}
          </div>
          <p className="text-zinc-600 text-xs mt-1">Thumbnail shown on market cards and detail page header.</p>
        </div>

        {/* Outcomes */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-zinc-400 text-xs mb-1 block">Artist / Option A</label>
            <input
              value={outcomeYes}
              onChange={e => setOutcomeYes(e.target.value)}
              placeholder="e.g., BRUNO MARS"
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-violet-500"
            />
            <div className="flex items-center gap-2 mt-2">
              {imageA && (
                <img src={URL.createObjectURL(imageA)} alt="" className="w-16 h-16 rounded-full object-cover ring-1 ring-zinc-600" />
              )}
              <div className="flex-1">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={e => handleImageSelect(e.target.files?.[0] ?? null, setImageA)}
                  className="w-full text-xs text-zinc-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:bg-zinc-700 file:text-zinc-300"
                />
              </div>
              {imageA && (
                <button type="button" onClick={() => setImageA(null)} className="text-xs text-red-400 hover:text-red-300">Remove</button>
              )}
            </div>
          </div>
          <div>
            <label className="text-zinc-400 text-xs mb-1 block">Artist / Option B</label>
            <input
              value={outcomeNo}
              onChange={e => setOutcomeNo(e.target.value)}
              placeholder="e.g., RIHANNA"
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-violet-500"
            />
            <div className="flex items-center gap-2 mt-2">
              {imageB && (
                <img src={URL.createObjectURL(imageB)} alt="" className="w-16 h-16 rounded-full object-cover ring-1 ring-zinc-600" />
              )}
              <div className="flex-1">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={e => handleImageSelect(e.target.files?.[0] ?? null, setImageB)}
                  className="w-full text-xs text-zinc-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:bg-zinc-700 file:text-zinc-300"
                />
              </div>
              {imageB && (
                <button type="button" onClick={() => setImageB(null)} className="text-xs text-red-400 hover:text-red-300">Remove</button>
              )}
            </div>
          </div>
        </div>
        {imageError && <p className="text-red-400 text-xs">{imageError}</p>}

        {/* Opening odds */}
        <div>
          <label className="text-zinc-400 text-xs uppercase tracking-wider mb-2 block">Opening Odds</label>
          <OddsSlider value={yesPriceCents} onChange={setYesPriceCents} />
        </div>

        {/* Duration (replaces old frequency dropdown + close date picker) */}
        <div>
          <label className="text-zinc-400 text-xs uppercase tracking-wider mb-2 block">Duration</label>
          <div className="flex rounded-lg overflow-hidden border border-zinc-700">
            {DURATION_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setChartFrequency(opt.value)}
                className={`flex-1 py-2 text-sm font-medium transition-colors ${
                  chartFrequency === opt.value
                    ? 'bg-violet-600 text-white'
                    : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-zinc-500 text-xs mt-1.5">{durationHint}</p>
          {chartFrequency === 'monthly' && (
            <input
              type="datetime-local"
              value={monthlyDeadline}
              onChange={e => setMonthlyDeadline(e.target.value)}
              className="w-full mt-2 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-violet-500"
            />
          )}
        </div>

        {/* Resolution Criteria (optional) */}
        <div>
          <label className="text-zinc-400 text-xs uppercase tracking-wider mb-1.5 block">Resolution Criteria (optional)</label>
          <textarea
            value={resolutionCriteria}
            onChange={e => setResolutionCriteria(e.target.value)}
            placeholder="Leave empty for default Spotify resolution. Or describe custom rules, e.g., &quot;Resolves YES if Drake mentions Metro Boomin 3+ times on ICEMAN.&quot;"
            rows={3}
            className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-violet-500 resize-none"
          />
          <p className="text-zinc-600 text-xs mt-1">If empty, defaults to &quot;Resolves via verified Spotify streaming data.&quot;</p>
        </div>

        {/* Featured Market toggle */}
        <div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isFeatured}
              onChange={e => setIsFeatured(e.target.checked)}
              className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-violet-500 focus:ring-violet-500 focus:ring-offset-0 accent-violet-500"
            />
            <span className="text-zinc-400 text-xs uppercase tracking-wider">Featured Market</span>
          </label>
          {isFeatured && (
            <div className="mt-3 space-y-3 pl-6 border-l-2 border-violet-600/30">
              <div>
                <label className="text-zinc-400 text-xs mb-1 block">Featured Hero Image</label>
                <div className="flex items-center gap-3">
                  {featuredImage && (
                    <img src={URL.createObjectURL(featuredImage)} alt="" className="w-16 h-16 rounded-lg object-contain ring-1 ring-zinc-600 bg-zinc-800" />
                  )}
                  <div className="flex-1">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={e => handleImageSelect(e.target.files?.[0] ?? null, setFeaturedImage)}
                      className="w-full text-xs text-zinc-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:bg-zinc-700 file:text-zinc-300"
                    />
                  </div>
                  {featuredImage && (
                    <button type="button" onClick={() => setFeaturedImage(null)} className="text-xs text-red-400 hover:text-red-300">Remove</button>
                  )}
                </div>
                <p className="text-zinc-600 text-xs mt-1">Transparent PNG displayed on the right side of the featured card.</p>
              </div>
              <div>
                <label className="text-zinc-400 text-xs mb-1 block">News Snippet</label>
                <textarea
                  value={newsSnippet}
                  onChange={e => setNewsSnippet(e.target.value)}
                  placeholder="Brief context for the featured hero section..."
                  rows={2}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-violet-500 resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Polymarket link (optional) */}
        <div>
          <label className="text-zinc-400 text-xs uppercase tracking-wider mb-2 block">Related Polymarket (optional)</label>
          <input
            value={polymarketTitle}
            onChange={e => setPolymarketTitle(e.target.value)}
            placeholder="Polymarket market title"
            className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-violet-500 mb-2"
          />
          <input
            value={polymarketUrl}
            onChange={e => setPolymarketUrl(e.target.value)}
            placeholder="https://polymarket.com/event/..."
            className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-violet-500"
          />
        </div>

        {/* Market ID */}
        <div>
          <label className="text-zinc-400 text-xs mb-1 block">Market ID (unique)</label>
          <div className="flex gap-2">
            <input type="number" value={marketId} onChange={e => setMarketId(parseInt(e.target.value))}
              className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none" />
            <button onClick={() => setMarketId(Math.floor(Math.random() * 1000000))}
              className="px-3 py-2 bg-zinc-700 hover:bg-zinc-600 text-zinc-300 text-sm rounded-lg">Randomize</button>
          </div>
        </div>

        {error && <div className="bg-red-950/30 border border-red-800 rounded-lg p-3 text-red-400 text-sm">{error}</div>}
        {success && <div className="bg-emerald-950/30 border border-emerald-800 rounded-lg p-3 text-emerald-400 text-sm">{success}</div>}

        <button onClick={handleCreate} disabled={loading || !publicKey || !question || !coverImage || !imageA || !imageB}
          className="w-full py-3 bg-violet-600 hover:bg-violet-500 disabled:bg-zinc-700 disabled:text-zinc-500 text-white font-medium text-sm rounded-lg transition-colors">
          {loading ? 'Creating...' : 'Deploy Market'}
        </button>
        {(!coverImage || !imageA || !imageB) && (
          <p className="text-zinc-500 text-xs text-center mt-2">Upload all 3 images (cover, outcome A, outcome B) to enable market creation.</p>
        )}
      </div>
    </div>
  );
}
