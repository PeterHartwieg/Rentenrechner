import '../../ui/forms.css'
import './AssumptionsPanel.css'
import type { GermanRules } from '../../domain';
import { formatCurrency, formatNumber, formatPercent } from '../../utils/format';
import { ruleAreaValueYear } from '../../rules';
import { legalConstants } from '../../rules/legalConstants';

const GRV = legalConstants.grvAltersrente;
import { InfoTip } from '../../ui/InfoTip';
import { getTerm } from '../../content/terms';

interface AssumptionsPanelProps {
  show: boolean;
  onToggle: () => void;
  rules: GermanRules;
  bavMinAnnual: number;
  bavMinMonthly: number;
}

export function AssumptionsPanel({
  show,
  onToggle,
  rules,
  bavMinAnnual,
  bavMinMonthly,
}: AssumptionsPanelProps) {
  // Years the carried-over values belong to; equal to rules.year once re-issued.
  const tariffYear = ruleAreaValueYear('incomeTax')
  const basiszinsYear = ruleAreaValueYear('capitalGains.basiszins')

  return (
    <details
      className="disclosure-section assumptions-section"
      open={show}
      onToggle={(event) => {
        const isOpen = (event.currentTarget as HTMLDetailsElement).open
        if (isOpen !== show) onToggle()
      }}
    >
      <summary>
        <span className="disclosure-toggle">Regelwerte &amp; Quellen {rules.year}</span>
        <span className="disclosure-recap">BMF · DRV · GKV-SV</span>
      </summary>
      <div className="disclosure-content assumptions-content">
          <div className="assumptions-group">
            <h3>Einkommensteuer {rules.year}</h3>
            <dl>
              <div><dt>Grundfreibetrag</dt><dd>{formatCurrency(rules.incomeTax.basicAllowance, 0)} · <a href="https://www.gesetze-im-internet.de/estg/__32a.html" target="_blank" rel="noreferrer">EStG §32a</a>{tariffYear < rules.year && ` · Tarif ${tariffYear}, gilt ${rules.year} unverändert weiter`}</dd></div>
              <div><dt>Progressionszone 1 bis</dt><dd>{formatCurrency(rules.incomeTax.firstProgressionEnd, 0)}</dd></div>
              <div><dt>Progressionszone 2 bis</dt><dd>{formatCurrency(rules.incomeTax.secondProgressionEnd, 0)}</dd></div>
              <div><dt>Spitzensteuersatz ab</dt><dd>{formatCurrency(rules.incomeTax.topTaxStart, 0)}</dd></div>
              <div><dt>Soli-Freigrenze (Einkommensteuer)</dt><dd>{formatCurrency(rules.incomeTax.solidarityFreeTax, 0)}</dd></div>
              <div><dt>Arbeitnehmer-Pauschbetrag</dt><dd>{formatCurrency(rules.employeeAllowance, 0)} · <a href="https://www.gesetze-im-internet.de/estg/__9a.html" target="_blank" rel="noreferrer">EStG §9a</a></dd></div>
              <div><dt>Sonderausgaben-Pauschbetrag</dt><dd>{formatCurrency(rules.specialExpensesAllowance, 0)} · <a href="https://www.gesetze-im-internet.de/estg/__10c.html" target="_blank" rel="noreferrer">EStG §10c</a></dd></div>
            </dl>
          </div>

          <div className="assumptions-group">
            <h3>Sozialversicherung {rules.year}</h3>
            <dl>
              <div><dt>Beitragsbemessungsgrenze Rente/AV (BBG)</dt><dd>{formatCurrency(rules.socialSecurity.pensionCapYear, 0)} pro Jahr · <a href="https://www.bundesregierung.de/breg-de/aktuelles/beitragsgemessungsgrenzen-2386514" target="_blank" rel="noreferrer">Bundesregierung</a></dd></div>
              {rules.socialSecurity.careCapYear === rules.socialSecurity.healthCareCapYear ? (
                <div><dt>Beitragsbemessungsgrenze KV/PV (BBG)</dt><dd>{formatCurrency(rules.socialSecurity.healthCareCapYear, 0)} pro Jahr</dd></div>
              ) : (
                <>
                  <div><dt>Beitragsbemessungsgrenze KV (BBG)</dt><dd>{formatCurrency(rules.socialSecurity.healthCareCapYear, 0)} pro Jahr</dd></div>
                  <div><dt>Beitragsbemessungsgrenze PV (BBG)</dt><dd>{formatCurrency(rules.socialSecurity.careCapYear, 0)} pro Jahr</dd></div>
                </>
              )}
              <div><dt>Rentenversicherung AN/AG</dt><dd>{formatPercent(rules.socialSecurity.pensionEmployeeRate)} / {formatPercent(rules.socialSecurity.pensionEmployerRate)} · <a href="https://www.gesetze-im-internet.de/sgb_6/__158.html" target="_blank" rel="noreferrer">SGB VI §158</a></dd></div>
              <div><dt>Arbeitslosenversicherung AN/AG</dt><dd>{formatPercent(rules.socialSecurity.unemploymentEmployeeRate)} / {formatPercent(rules.socialSecurity.unemploymentEmployerRate)}</dd></div>
              <div><dt>Krankenversicherung allgemeiner Beitragssatz</dt><dd>{formatPercent(rules.socialSecurity.healthGeneralRate)} · <a href="https://www.gesetze-im-internet.de/sgb_5/__241.html" target="_blank" rel="noreferrer">SGB V §241</a></dd></div>
              <div><dt>Krankenversicherung ermäßigter Satz</dt><dd>{formatPercent(rules.socialSecurity.healthReducedRate)} · <a href="https://www.gesetze-im-internet.de/sgb_5/__243.html" target="_blank" rel="noreferrer">SGB V §243</a></dd></div>
              <div><dt>PV AN (kinderlos)</dt><dd>{formatPercent(rules.socialSecurity.careEmployeeChildlessRate)} · <a href="https://www.gesetze-im-internet.de/sgb_11/__55.html" target="_blank" rel="noreferrer">SGB XI §55</a></dd></div>
              <div><dt>PV AN (Grundsatz)</dt><dd>{formatPercent(rules.socialSecurity.careEmployeeBaseRate)}</dd></div>
              <div><dt>PV Arbeitgeber</dt><dd>{formatPercent(rules.socialSecurity.careEmployerRate)}</dd></div>
              <div><dt>PV Altersrentner (kinderlos)</dt><dd>{formatPercent(rules.socialSecurity.careRetirementChildlessRate)} · <a href="https://www.gesetze-im-internet.de/sgb_11/__57.html" target="_blank" rel="noreferrer">SGB XI §57</a></dd></div>
              <div><dt>KV-Freibetrag Versorgungsbezüge</dt><dd>{formatCurrency(rules.socialSecurity.kvFreibetragVersorgungMonthly, 2)} pro Monat · <a href="https://www.gesetze-im-internet.de/sgb_5/__226.html" target="_blank" rel="noreferrer">SGB V §226(2)</a></dd></div>
              <div><dt>Bezugsgröße</dt><dd>{formatCurrency(rules.socialSecurity.bezugsgroesseMonthly, 0)} pro Monat · <a href="https://www.gesetze-im-internet.de/sgb_4/__18.html" target="_blank" rel="noreferrer">SGB IV §18</a></dd></div>
            </dl>
          </div>

          <div className="assumptions-group">
            <h3>bAV-Grenzen {rules.year}</h3>
            <dl>
              <div><dt>Steuerfreie Grenze bAV (8 % BBG)</dt><dd>{formatCurrency(rules.socialSecurity.pensionCapYear * rules.bav.taxFreePctOfPensionCap, 0)} pro Jahr · <a href="https://www.gesetze-im-internet.de/estg/__3.html" target="_blank" rel="noreferrer">EStG §3 Nr. 63</a></dd></div>
              <div><dt>SV-freie Grenze bAV (4 % BBG)</dt><dd>{formatCurrency(rules.socialSecurity.pensionCapYear * rules.bav.socialSecurityFreePctOfPensionCap, 0)} pro Jahr · SvEV §1</dd></div>
              <div><dt>Gesetzlicher Mindest-AG-Zuschuss bAV</dt><dd>{formatPercent(rules.bav.statutoryEmployerSubsidyPct)} (begrenzt auf AG-SV-Ersparnis) · <a href="https://www.gesetze-im-internet.de/betravg/__1a.html" target="_blank" rel="noreferrer">BetrAVG §1a</a></dd></div>
              <div><dt>Mindest-Umwandlungsbetrag (§1a-Anspruch)</dt><dd>{formatCurrency(bavMinAnnual, 2)} pro Jahr · {formatCurrency(bavMinMonthly, 2)} pro Monat</dd></div>
            </dl>
          </div>

          <div className="assumptions-group">
            <h3>Kapitalertragsteuer {rules.year}</h3>
            <dl>
              <div><dt>Abgeltungsteuer</dt><dd>{formatPercent(rules.capitalGains.taxRate)} · <a href="https://www.gesetze-im-internet.de/estg/__32d.html" target="_blank" rel="noreferrer">EStG §32d</a></dd></div>
              <div><dt>Solidaritätszuschlag</dt><dd>{formatPercent(rules.capitalGains.solidarityRate)}</dd></div>
              <div><dt>Sparerpauschbetrag</dt><dd>{formatCurrency(rules.capitalGains.saverAllowance, 0)} pro Jahr · <a href="https://www.gesetze-im-internet.de/estg/__20.html" target="_blank" rel="noreferrer">EStG §20 Abs. 9</a></dd></div>
              <div><dt>Basiszins {basiszinsYear} (Vorabpauschale) <InfoTip text={getTerm('vorabpauschale')!.shortHelp} label="Vorabpauschale erklären" /></dt><dd>{formatPercent(rules.capitalGains.basiszins)} · <a href="https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Investmentsteuer/2026-01-13-basiszins-berechnung-vorabpauschale.html" target="_blank" rel="noreferrer">BMF 2026-01-13</a> · <a href="https://www.gesetze-im-internet.de/invstg_2018/__18.html" target="_blank" rel="noreferrer">InvStG §18</a>{basiszinsYear < rules.year && ` · Wert ${rules.year} noch nicht veröffentlicht`}</dd></div>
            </dl>
          </div>

          <div className="assumptions-group">
            <h3>Gesetzliche Rente (Schätzwerte)</h3>
            <dl>
              <div><dt>Vorläufiges Durchschnittsentgelt {rules.year}</dt><dd>{formatCurrency(rules.socialSecurity.durchschnittsentgelt, 0)} · SGB VI Anlage 1</dd></div>
              <div><dt>Aktueller Rentenwert</dt><dd>{formatCurrency(rules.socialSecurity.aktuellerRentenwert, 2)} pro Entgeltpunkt (seit 1.7.2026)</dd></div>
              <div><dt>Zugangsfaktor</dt><dd>1,0 bei Rentenbeginn zur Regelaltersgrenze ({formatNumber(GRV.regelaltersgrenzeMonths / 12, 0)} Jahre für jüngere Jahrgänge); −{formatPercent(GRV.zugangsfaktorAbschlagPerMonth, 1)} je Monat früher (frühestens mit {GRV.earliestClaimAgeYears}, setzt {GRV.wartezeitLangjaehrigYears} Jahre Wartezeit voraus), +{formatPercent(GRV.zugangsfaktorZuschlagPerMonth, 1)} je Monat später · <a href="https://www.gesetze-im-internet.de/sgb_6/__77.html" target="_blank" rel="noreferrer">SGB VI §77</a></dd></div>
              <div><dt>Rentenbeginn vor {GRV.earliestClaimAgeYears}</dt><dd>keine gesetzliche Altersrente im Ergebnis · <a href="https://www.gesetze-im-internet.de/sgb_6/__236.html" target="_blank" rel="noreferrer">SGB VI §236</a></dd></div>
              <div><dt>Rentenartfaktor</dt><dd>1,0 (Altersrente) · <a href="https://www.gesetze-im-internet.de/sgb_6/__67.html" target="_blank" rel="noreferrer">SGB VI §67</a></dd></div>
            </dl>
            <p className="assumptions-note">
              Diese Schätzwerte dienen nur zur Abschätzung der gesetzlichen Rente und ihrer Minderung durch bAV-Umwandlung.
              Die tatsächliche Rente hängt von der vollständigen Erwerbsbiografie ab. Nicht berücksichtigt: die
              abschlagsfreie Rente nach {GRV.wartezeitBesondersLangjaehrigYears} Jahren Wartezeit, Schwerbehinderung und
              Vertrauensschutz-Regeln. Ob die Wartezeit für eine vorzeitige Rente erfüllt ist, prüft der Rechner nicht.
            </p>
          </div>
      </div>
    </details>
  );
}
