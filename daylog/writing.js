const LABEL_PATTERN=/^(结论|原因|计划|反思|复盘|心得|观察|教训|明日计划|买入理由|卖出理由|风险|心情|收获|记录|事件)[：:]/;
const MARKED_PATTERN=/\*\*([^*\n]+)\*\*$/;

export function smartType(input,enabled){
  if(!enabled)return false;
  const selection=getSelection();
  if(!selection.rangeCount||!selection.isCollapsed)return false;
  const node=selection.focusNode;
  if(node?.nodeType!==3||!input.contains(node)||node.parentElement.closest('b,strong'))return false;
  const offset=selection.focusOffset;
  const markedStart=Math.max(0,offset-160);
  const marked=MARKED_PATTERN.exec(node.data.slice(markedStart,offset));
  const label=node.previousSibling?null:LABEL_PATTERN.exec(node.data.slice(0,Math.min(offset,24)));
  const match=marked||label;
  if(!match)return false;
  const matchIndex=marked?markedStart+match.index:match.index;
  const strong=document.createElement('strong');
  strong.textContent=marked?match[1]:match[0];
  const tail=node.splitText(offset);
  const source=node.splitText(matchIndex);
  source.splitText(match[0].length);
  source.replaceWith(strong);
  tail.insertData(0,'\u200b');
  const range=document.createRange();
  range.setStart(tail,1);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}
export function pastePlain(e){e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))}
