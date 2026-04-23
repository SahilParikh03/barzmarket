interface MarketInfoProps {
  question: string;
  oracleSource?: {
    chartRegion: string;
    chartFrequency: string;
    chartDate: string;
    chartCategory: string;
  };
  resolutionDeadline: bigint;
  createdAt?: bigint;
  resolutionCriteria?: string | null;
}

export function MarketInfo({ question, oracleSource, resolutionDeadline, resolutionCriteria }: MarketInfoProps) {
  const deadline = new Date(Number(resolutionDeadline) * 1000);
  const deadlineStr = deadline.toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short'
  });

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
      <h3 className="text-white font-medium mb-4">Market Info</h3>

      <div className="space-y-3 text-sm">
        <div>
          <span className="text-zinc-500 text-xs uppercase tracking-wider">Question</span>
          <p className="text-zinc-100 mt-0.5">{question}</p>
        </div>

        <div>
          <span className="text-zinc-500 text-xs uppercase tracking-wider">Resolution</span>
          <p className="text-zinc-100 mt-0.5">{deadlineStr}</p>
        </div>

        <div>
          <span className="text-zinc-500 text-xs uppercase tracking-wider">Resolution Criteria</span>
          <p className="text-zinc-100 mt-0.5">
            {resolutionCriteria || 'Resolves via verified Spotify streaming data.'}
          </p>
        </div>

        {oracleSource && (
          <div>
            <span className="text-zinc-500 text-xs uppercase tracking-wider">Data Source</span>
            <p className="text-zinc-100 mt-0.5">
              Spotify {oracleSource.chartRegion.toUpperCase()} {oracleSource.chartFrequency} {oracleSource.chartCategory} chart &mdash; {oracleSource.chartDate}
            </p>
            <a
              href={`https://kworb.net/spotify/country/${oracleSource.chartRegion}_${oracleSource.chartFrequency}.html`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-violet-400 hover:text-violet-300 text-xs mt-0.5 inline-block"
            >
              View on Kworb &rarr;
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
