"""Inject a controllable clock in two Shader Graph copies for offline comparison."""
import copy
import json
from pathlib import Path
import uuid


def freeze(path):
    source = path.read_text(encoding="utf-8-sig").strip()
    nodes = {}
    while source:
        node, end = json.JSONDecoder().raw_decode(source)
        nodes[node["m_ObjectId"]] = node
        source = source[end:].strip()
    graph = next(iter(nodes.values()))
    prop = copy.deepcopy(next(n for n in nodes.values() if n.get('m_Name') in ('Timespeed','Emissionsg')))
    old = prop['m_ObjectId']
    prop['m_ObjectId'] = uuid.uuid4().hex
    prop['m_Guid']['m_GuidSerialized'] = str(uuid.uuid4())
    prop.update(m_Name='BtwSeconds', m_DefaultReferenceName='_BtwSeconds',
                m_OverrideReferenceName='_BtwSeconds', m_RefNameGeneratedByDisplayName='BtwSeconds')
    template = next(n for n in nodes.values() if n.get("m_Property",{}).get("m_Id")==old)
    nodes[prop['m_ObjectId']] = prop
    graph['m_Properties'].append(dict(m_Id=prop['m_ObjectId']))
    # Keep original edges and output slot 0. Only Time in seconds is connected.
    for node in list(nodes.values()):
        if node['m_Type'].endswith('.TimeNode'):
            key = node['m_ObjectId']
            assert all(e['m_OutputSlot']['m_SlotId']==0 for e in graph['m_Edges']
                       if e['m_OutputSlot']['m_Node']['m_Id']==key)
            replacement = copy.deepcopy(template)
            replacement.update(m_ObjectId=key, m_Property=dict(m_Id=prop['m_ObjectId']),
                               m_Slots=node['m_Slots'][:1], m_DrawState=node['m_DrawState'])
            nodes[key] = replacement
    path.write_text('\n\n'.join(json.dumps(n,ensure_ascii=False,indent=4) for n in nodes.values()),encoding='utf8')


assets = Path(__file__).resolve().parents[2] / 'artifacts/phase-09/review/Assets'
if __name__ == '__main__':
    for name in ['Arts/Material/Water1.shadergraph','Arts/Shaders/URP/URPMetallicRoughnessOpaqueOrMask_Huetime.shadergraph']:
        target = assets / name
        assert target.resolve().is_relative_to(assets.parent.resolve())
        freeze(target)
