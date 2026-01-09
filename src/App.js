import React, { useState, useRef } from 'react';
import Papa from 'papaparse';
import * as d3 from 'd3';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import './App.css';

// Helper function to calculate total employees and managers in a branch, and direct reports
const calculateBranchMetrics = (node) => {
  let totalEmployees = 1; // Count the current node as an employee
  let totalManagers = 0;
  let directReports = 0;

  if (node.children && node.children.length > 0) {
    totalManagers = 1; // Current node is a manager
    directReports = node.children.length; // Number of direct reports
    node.children.forEach(child => {
      const childMetrics = calculateBranchMetrics(child);
      totalEmployees += childMetrics.totalEmployees;
      totalManagers += childMetrics.totalManagers;
    });
  }
  return { totalEmployees, totalManagers, directReports };
};


function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [totalEmployees, setTotalEmployees] = useState(0);
  const [totalManagers, setTotalManagers] = useState(0);
  const [orphanedNodesCount, setOrphanedNodesCount] = useState(0);
  const [lowSoCCount, setLowSoCCount] = useState(0);
  const chartContainer = useRef(null);

  const handleFileUpload = (event) => {
    const file = event.target.files[0];
    if (file) {
      if (file.type !== 'text/csv') {
        setError('Invalid file type. Please upload a .csv file.');
        setData(null);
        return;
      }

      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          const { data: parsedData, errors } = results;
          if (errors.length) {
            setError('Error parsing CSV file.');
            setData(null);
            return;
          }
          if (!parsedData[0].hasOwnProperty('Employee UID') || !parsedData[0].hasOwnProperty('Manager UID')) {
            setError('CSV file must contain "Employee UID" and "Manager UID" columns. For better display, consider including "Employee Name" and "Manager Name" columns.');
            setData(null);
            return;
          }

          // --- New Logic for Orphans and SoC ---

          const employeeMap = new Map(parsedData.map(e => [e['Employee UID'], e]));
          const managerSet = new Set(parsedData.map(e => e['Manager UID']).filter(Boolean));

          let orphans = 0;
          const chartData = parsedData.filter(employee => {
            const isManaged = employee['Manager UID'] && employeeMap.has(employee['Manager UID']);
            const isManager = managerSet.has(employee['Employee UID']);
            if (!isManaged && !isManager) {
              orphans++;
              return false; // Exclude orphan
            }
            return true; // Include in chart
          });

          setOrphanedNodesCount(orphans);
          
          const uniqueManagers = new Set(chartData.map(e => e['Manager UID']).filter(Boolean));
          setTotalEmployees(chartData.length);
          setTotalManagers(uniqueManagers.size);

          const hierarchy = buildHierarchy(chartData);
          
          if (hierarchy) {
            // Calculate SoC and count low SoC managers
            let lowSocManagers = 0;
            const rootNode = d3.hierarchy(hierarchy);
            rootNode.descendants().forEach(node => {
              if (node.children) { // It's a manager
                const metrics = calculateBranchMetrics(node);
                node.data.directReports = metrics.directReports;
                if (metrics.directReports < 8) {
                  lowSocManagers++;
                }
                if (metrics.totalManagers > 0) {
                  node.data.spanOfControl = ((metrics.totalEmployees - 1) / metrics.totalManagers).toFixed(2);
                } else {
                  node.data.spanOfControl = 'N/A';
                }
              }
            });
            setLowSoCCount(lowSocManagers);
            setData(hierarchy);
            setError(null);
          }
        },
      });
    }
  };

  const buildHierarchy = (data) => {
    if (!data || data.length === 0) {
      return null;
    }
    
    const dataMap = data.reduce((map, node) => {
      map[node['Employee UID']] = node;
      return map;
    }, {});

    const roots = [];
    data.forEach((node) => {
      // Use Manager UID for hierarchy building
      const managerId = node['Manager UID'];
      if (managerId && dataMap[managerId]) {
        const manager = dataMap[managerId];
        (manager.children || (manager.children = [])).push(node);
      } else {
        roots.push(node);
      }
    });

    if (roots.length === 1) {
      return roots[0];
    } else if (roots.length > 1) {
      // If there are multiple root nodes, create a virtual root to contain them.
      return {
        'Employee UID': 'Virtual Root',
        'Employee Name': 'Virtual Root',
        children: roots,
      };
    } else {
      // Fallback for circular refs or single-node charts
      return data[0]; 
    }
  };

  const exportToPng = () => {
    if (chartContainer.current) {
      html2canvas(chartContainer.current, { scale: 5 }).then((canvas) => {
        const link = document.createElement('a');
        link.download = 'org-chart.png';
        link.href = canvas.toDataURL('image/png');
        link.click();
      });
    }
  };

  const exportToPdf = () => {
    if (chartContainer.current) {
      html2canvas(chartContainer.current, { scale: 3 }).then((canvas) => {
        const imgData = canvas.toDataURL('image/png');
        const pdf = new jsPDF();
        const imgProps = pdf.getImageProperties(imgData);
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
        pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
        pdf.save('org-chart.pdf');
      });
    }
  };

  return (
    <div className="App">
      <header className="App-header">
        <h1>Org Chart Generator</h1>
        <input type="file" onChange={handleFileUpload} accept=".csv" />
        {error && <p className="error">{error}</p>}
        {data && (
          <div className="summary-info">
            <p>Total Employees (in chart): {totalEmployees}</p>
            <p>Total Managers (in chart): {totalManagers}</p>
            <p>Orphaned Nodes (not shown): {orphanedNodesCount}</p>
            <p>Micro Teams (&lt;8): {lowSoCCount}</p>
          </div>
        )}
        </header>
      <main>
        <div className="chart-container" ref={chartContainer}>
          {data && <OrgChart data={data} />}
        </div>
        {data && (
          <div className="controls">
            <button onClick={exportToPng}>Export as PNG</button>
            <button onClick={exportToPdf}>Export as PDF</button>
          </div>
        )}
      </main>
    </div>
  );
}

const OrgChart = ({ data }) => {
  const svgRef = useRef();

  React.useEffect(() => {
    if (data) {
      const root = d3.hierarchy(data);
      // Increase the size of the tree layout to give the chart more space
      const treeLayout = d3.tree().size([10000, 5000]);
      treeLayout(root);

      const svg = d3.select(svgRef.current);
      svg.selectAll('*').remove();

      const g = svg.append('g');

      const zoom = d3.zoom().on('zoom', (event) => {
        g.attr('transform', event.transform);
      });

      svg.call(zoom);

      g.selectAll('.link')
        .data(root.links())
        .enter()
        .append('path')
        .attr('class', (d) => {
          const sourceNode = d.source.data;
          if (sourceNode.children && sourceNode.directReports < 8) {
            return 'link link-low-soc';
          }
          return 'link';
        })
        .attr(
          'd',
          d3
            .linkVertical()
            .x((d) => d.x)
            .y((d) => d.y)
        );

      const node = g
        .selectAll('.node')
        .data(root.descendants())
        .enter()
        .append('g')
        .attr('class', 'node')
        .attr('transform', (d) => `translate(${d.x},${d.y})`);

      node.append('circle').attr('r', 10);

      // Employee Name / UID (main label) and Manager Name for managers
      node
        .append('text')
        .attr('dy', '-0.5em') // Position for employee name
        .attr('y', (d) => (d.children ? -20 : 20))
        .attr('text-anchor', 'middle')
        .text((d) => {
          const employeeName = d.data['Employee Name'] || d.data['Employee UID'];
          let label = employeeName;
          if (d.children) { // If it's a manager
            label = `(Manager) ${employeeName}`;
            if (d.data['Manager Name']) { // If this manager has a manager
              label += ` (Reports to: ${d.data['Manager Name']})`;
            }
          }
          return label;
        });

      // Span of Control (if node is a manager)
      node
        .filter(d => d.children && d.data.spanOfControl && d.data.spanOfControl !== 'N/A')
        .append('text')
        .attr('dy', '0.5em') // Below employee name
        .attr('y', (d) => (d.children ? -20 : 20))
        .attr('text-anchor', 'middle')
        .attr('class', (d) => {
          const soc = parseFloat(d.data.spanOfControl);
          return soc < 8 ? 'soc-low' : '';
        })
        .text((d) => `SoC: 1:${d.data.spanOfControl}`);

      // Center the chart
      const bounds = g.node().getBBox();
      const parent = g.node().parentElement;
      const fullWidth = parent.clientWidth,
        fullHeight = parent.clientHeight;
      const width = bounds.width,
        height = bounds.height;
      const midX = bounds.x + width / 2,
        midY = bounds.y + height / 2;
      if (width === 0 || height === 0) return; // nothing to fit
      const scale = 0.85 / Math.max(width / fullWidth, height / fullHeight);
      const translate = [
        fullWidth / 2 - scale * midX,
        fullHeight / 2 - scale * midY,
      ];

      svg
        .transition()
        .duration(750)
        .call(
          zoom.transform,
          d3.zoomIdentity.translate(translate[0], translate[1]).scale(scale)
        );
    }
  }, [data]);

  return <svg ref={svgRef} width="100%" height="100%"></svg>;
};

export default App;