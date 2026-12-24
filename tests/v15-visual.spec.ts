import {test,expect,type Page} from "@playwright/test";
import {createRealStudy} from "./helpers/real-study";

const views = [[1440,900],[390,844],[320,800]] as const;
async function measure(page:Page) {
  await page.evaluate(async () => {await document.fonts.ready;window.scrollTo(0,0);});
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const doc = document.documentElement;
    const actions = Array.from(document.querySelectorAll<HTMLElement>("button, a[href], [role=tab], input, select, textarea, summary"));
    const covered:string[] = [];
    const visible = actions.filter(a => a.checkVisibility() && !a.closest("[inert],[aria-hidden=true]"));
    for (const action of visible) {
      const box = action.getBoundingClientRect();
      if (box.width < 18 || box.height < 18 || getComputedStyle(action).visibility !== "visible" || action.closest("[inert],[aria-hidden=true]")) continue;
      const x = box.left + box.width/2, y = box.top + box.height/2;
      if (y < 0 || y >= innerHeight || x<0 || x>=doc.clientWidth) continue;
      const front = document.elementFromPoint(x,y)?.closest("button, a[href], [role=tab], input, select, textarea, summary");
      if (!front || action.contains(front) || front.contains(action)) continue;
      // Scrolling content can pass behind the fixed tab bar. Two fixed controls must never collide.
      if (action.closest("main") && front.closest(".mobile-navigation") &&
          !action.closest(".fixed,.sticky") && box.bottom>innerHeight-85) continue;
      const label = (el:Element) => (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0,40);
      covered.push(label(action)+" / "+label(front));
    }
    const wide = visible.filter(a => a.offsetWidth > 0 && a.getBoundingClientRect().right > doc.clientWidth+0.5 && !a.closest("[role=tablist]")).slice(0,3)
      .map(a => [a.textContent?.slice(0,24),a.getBoundingClientRect().right]);
    return {overflow:doc.scrollWidth-Math.min(doc.clientWidth,Math.round(doc.getBoundingClientRect().width)),covered,wide};
  });
}
for (const theme of ["light","dark","amoled"]) {
  test("V1.5 capturas sem overflow e controles acessíveis · "+theme,async ({page})=>{
    test.setTimeout(195000);
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.setViewportSize({width:1440,height:900});
    const id = await createRealStudy(page,"Estruturas de dados guardam informações. Vetores permitem acesso por índice. Listas encadeadas ligam os nós.");
    await page.evaluate(value=>localStorage.setItem("studyai-theme",value),theme);
    const cases = [
      ["inicio","/","Missões e troféus"],["arcade","/arcade","Conjunto de estudo"],
      ["leitor","/estudo?tema="+id,"Vetores permitem"],["provas","/provas","Simulado realista"],
      ["lab","/lab","Regex Tester"],["skins","/configuracoes#skins","Sépia Papel"],
      ["conta","/conta","Criar conta"],
    ];
    for (const [label,url,ready] of cases) {
      await page.goto(url);
      await expect(page.locator("html")).toHaveClass(new RegExp("\\b"+theme+"\\b"));
      await expect(page.getByText(ready,{exact:false}).first()).toBeVisible({timeout:22000});
      await page.addStyleTag({content:"nextjs-portal { display: none !important; }"});
      for (const [width,height] of views) {
        await page.setViewportSize({width,height});
        const context = theme+" "+label+" "+width;
        const {overflow,covered,wide} = await measure(page);
        expect.soft(overflow,context+" "+JSON.stringify(wide)).toBeLessThanOrEqual(0);
        expect.soft(wide,context).toEqual([]);
        expect.soft(covered,context).toEqual([]);
        if (label === "skins") {
          await page.locator("#skins").evaluate(el => el.scrollIntoView({block:"start",behavior:"instant"}));
          for (const name of ["Cantos","Densidade"]) {
            const spare = await page.locator("#skins").getByLabel(name).evaluate(el => {
              const select = el as HTMLSelectElement;
              const canvas = document.createElement("canvas").getContext("2d")!;
              const style = getComputedStyle(select);
              canvas.font = style.fontWeight+" "+style.fontSize+" "+style.fontFamily;
              const text = Math.max(...Array.from(select.options, opt => canvas.measureText(opt.text).width));
              return select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - text;
            });
            expect.soft(spare,context+" "+name+" e seta").toBeGreaterThanOrEqual(20);
          }
        }
        await page.screenshot({path:`test-results/v15-shots/${width}x${height}/${theme}-${label}.png`,animations:"disabled"});
      }
    }
  });
}
